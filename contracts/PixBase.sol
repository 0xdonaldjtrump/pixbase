// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ERC721Enumerable} from "@openzeppelin/contracts/token/ERC721/extensions/ERC721Enumerable.sol";
import {ERC2981} from "@openzeppelin/contracts/token/common/ERC2981.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

/**
 * @title PixBase - photo NFTs stored 100% on the Base blockchain
 * @notice Upload a photo, mint it as an ERC-721. The image bytes are written on-chain
 *         (SSTORE2 data contracts), tokenURI is built on-chain - no IPFS, no server.
 *         Includes a built-in marketplace (list / buy with creator royalties, EIP-2981),
 *         likes, on-chain comments, tips and creator stats.
 */
contract PixBase is ERC721Enumerable, ERC2981, Ownable, ReentrancyGuard {
    using Strings for uint256;
    using Strings for address;
    using Strings for string;

    // ------------------------------------------------------------------ types
    struct Pix {
        address creator;
        uint40 created;
        uint8 mime;
        bool hidden;
        uint32 likes;
        uint32 size;
        string title;
        string description;
        address[] chunks;
    }

    struct PixView {
        uint256 id;
        address owner;
        address creator;
        uint40 created;
        uint8 mime;
        bool hidden;
        uint32 likes;
        uint32 size;
        uint96 royaltyBps;
        uint256 price;
        uint256 comments;
        string title;
        string description;
    }

    struct Comment {
        address author;
        uint40 time;
        string text;
    }

    struct Stats {
        uint32 minted;
        uint32 sold;
        uint32 bought;
        uint32 likesReceived;
        uint128 earnedWei;
    }

    // ---------------------------------------------------------------- storage
    uint256 public constant MAX_CHUNK = 24_575;
    uint256 public constant MAX_MINT_FEE = 0.01 ether;
    uint16 public constant MAX_PLATFORM_BPS = 1_000; // 10 %
    uint96 public constant MAX_ROYALTY_BPS = 1_000; // 10 %

    uint256 public mintFee = 0.00002 ether;
    uint16 public platformFeeBps = 250; // 2.5 % of sales and tips
    uint32 public maxBytes = 48_000;
    bool public paused;

    uint256 public totalMinted;
    uint256 public volumeWei;
    uint256 public totalPendingWei;

    mapping(uint256 => Pix) private _pix;
    mapping(uint256 => mapping(address => bool)) public liked;
    mapping(uint256 => Comment[]) private _comments;
    mapping(uint256 => uint256) public priceOf;
    mapping(address => uint256) public pendingWithdrawals;
    mapping(address => uint256[]) private _created;
    mapping(address => Stats) public stats;

    uint256[] private _listed;
    mapping(uint256 => uint256) private _listedPos; // index + 1

    // ----------------------------------------------------------------- events
    event Minted(uint256 indexed id, address indexed creator, address indexed to, string title, uint32 size);
    event Liked(uint256 indexed id, address indexed user, bool liked);
    event Commented(uint256 indexed id, address indexed author, uint256 index, string text);
    event Tipped(uint256 indexed id, address indexed from, address indexed creator, uint256 amount);
    event Listed(uint256 indexed id, address indexed seller, uint256 price);
    event Unlisted(uint256 indexed id);
    event Sold(uint256 indexed id, address indexed seller, address indexed buyer, uint256 price);
    event Hidden(uint256 indexed id, bool hidden);
    event SettingsChanged(uint256 mintFee, uint16 platformFeeBps, uint32 maxBytes, bool paused);
    event MetadataUpdate(uint256 _tokenId); // EIP-4906
    event ContractURIUpdated(); // ERC-7572

    // ----------------------------------------------------------------- errors
    error Paused();
    error FeeTooLow(uint256 required, uint256 sent);
    error BadTitle();
    error BadText();
    error BadImage();
    error TooBig(uint256 size, uint256 max);
    error BadRoyalty();
    error NotTokenOwner();
    error NotListed();
    error WrongPrice(uint256 price, uint256 sent);
    error OwnToken();
    error NothingToWithdraw();
    error TransferFailed();
    error StoreFailed();
    error TooHigh();

    constructor(address admin) ERC721("PixBase", "PIX") Ownable(admin) {}

    modifier whenActive() {
        if (paused) revert Paused();
        _;
    }

    // ============================================================== minting
    /// @param to receiver of the NFT (address(0) = yourself) - lets you mint a photo as a gift
    /// @param mime 0 = JPEG, 1 = WebP, 2 = PNG, 3 = GIF
    /// @param chunks the image bytes split into pieces of max 24 575 bytes
    function mint(
        address to,
        string calldata title,
        string calldata description,
        uint8 mime,
        uint96 royaltyBps,
        bytes[] calldata chunks
    ) external payable whenActive nonReentrant returns (uint256 id) {
        if (msg.value < mintFee) revert FeeTooLow(mintFee, msg.value);
        uint256 tl = bytes(title).length;
        if (tl == 0 || tl > 60) revert BadTitle();
        if (bytes(description).length > 500) revert BadText();
        if (royaltyBps > MAX_ROYALTY_BPS) revert BadRoyalty();
        uint256 n = chunks.length;
        if (n == 0 || n > 4 || mime > 3) revert BadImage();
        _checkMagic(mime, chunks[0]);

        uint256 total;
        address[] memory ptrs = new address[](n);
        for (uint256 i; i < n; ++i) {
            uint256 len = chunks[i].length;
            if (len == 0 || len > MAX_CHUNK) revert BadImage();
            total += len;
            ptrs[i] = _store(chunks[i]);
        }
        if (total > maxBytes) revert TooBig(total, maxBytes);

        if (to == address(0)) to = msg.sender;
        id = ++totalMinted;
        Pix storage p = _pix[id];
        p.creator = msg.sender;
        p.created = uint40(block.timestamp);
        p.mime = mime;
        p.size = uint32(total);
        p.title = title;
        p.description = description;
        p.chunks = ptrs;
        _created[msg.sender].push(id);
        stats[msg.sender].minted += 1;

        if (royaltyBps > 0) _setTokenRoyalty(id, msg.sender, royaltyBps);
        _mint(to, id);
        emit Minted(id, msg.sender, to, title, uint32(total));
        _pay(owner(), msg.value); // mint fee (and anything extra) goes to the admin
    }

    function _checkMagic(uint8 mime, bytes calldata d) private pure {
        if (d.length < 12) revert BadImage();
        bool ok;
        if (mime == 0) ok = d[0] == 0xFF && d[1] == 0xD8 && d[2] == 0xFF;
        else if (mime == 1) ok = d[0] == "R" && d[1] == "I" && d[2] == "F" && d[3] == "F" && d[8] == "W" && d[9] == "E" && d[10] == "B" && d[11] == "P";
        else if (mime == 2) ok = d[0] == 0x89 && d[1] == "P" && d[2] == "N" && d[3] == "G";
        else ok = d[0] == "G" && d[1] == "I" && d[2] == "F" && d[3] == "8";
        if (!ok) revert BadImage();
    }

    /// @dev SSTORE2: deploys a data contract whose code is 0x00 ++ data
    function _store(bytes calldata data) private returns (address ptr) {
        bytes memory code = abi.encodePacked(hex"600B5981380380925939F3", hex"00", data);
        assembly {
            ptr := create(0, add(code, 32), mload(code))
        }
        if (ptr == address(0)) revert StoreFailed();
    }

    function _load(address ptr) private view returns (bytes memory data) {
        assembly {
            let size := sub(extcodesize(ptr), 1)
            data := mload(0x40)
            mstore(0x40, add(add(data, 32), and(add(size, 31), not(31))))
            mstore(data, size)
            extcodecopy(ptr, add(data, 32), 1, size)
        }
    }

    // ================================================================ social
    function like(uint256 id) external {
        _requireOwned(id);
        bool now_ = !liked[id][msg.sender];
        liked[id][msg.sender] = now_;
        Pix storage p = _pix[id];
        if (now_) {
            p.likes += 1;
            stats[p.creator].likesReceived += 1;
        } else {
            p.likes -= 1;
            stats[p.creator].likesReceived -= 1;
        }
        emit Liked(id, msg.sender, now_);
        emit MetadataUpdate(id);
    }

    function comment(uint256 id, string calldata text) external whenActive {
        _requireOwned(id);
        uint256 l = bytes(text).length;
        if (l == 0 || l > 280) revert BadText();
        _comments[id].push(Comment(msg.sender, uint40(block.timestamp), text));
        emit Commented(id, msg.sender, _comments[id].length - 1, text);
    }

    /// @notice Send a tip to the creator of a photo (platform keeps platformFeeBps).
    function tip(uint256 id) external payable nonReentrant {
        _requireOwned(id);
        if (msg.value == 0) revert FeeTooLow(1, 0);
        address creator = _pix[id].creator;
        uint256 fee = (msg.value * platformFeeBps) / 10_000;
        stats[creator].earnedWei += uint128(msg.value - fee);
        emit Tipped(id, msg.sender, creator, msg.value);
        _pay(owner(), fee);
        _pay(creator, msg.value - fee);
    }

    // =========================================================== marketplace
    function list(uint256 id, uint256 price) external whenActive {
        if (ownerOf(id) != msg.sender) revert NotTokenOwner();
        if (price == 0) revert WrongPrice(0, 0);
        priceOf[id] = price;
        if (_listedPos[id] == 0) {
            _listed.push(id);
            _listedPos[id] = _listed.length;
        }
        emit Listed(id, msg.sender, price);
    }

    function unlist(uint256 id) external {
        if (ownerOf(id) != msg.sender) revert NotTokenOwner();
        if (priceOf[id] == 0) revert NotListed();
        _unlist(id);
    }

    function buy(uint256 id) external payable whenActive nonReentrant {
        uint256 price = priceOf[id];
        if (price == 0) revert NotListed();
        if (msg.value != price) revert WrongPrice(price, msg.value);
        address seller = ownerOf(id);
        if (seller == msg.sender) revert OwnToken();

        uint256 fee = (price * platformFeeBps) / 10_000;
        (address rcv, uint256 roy) = royaltyInfo(id, price);
        if (rcv == seller) roy = 0;
        uint256 rest = price - fee - roy;

        volumeWei += price;
        stats[seller].sold += 1;
        stats[seller].earnedWei += uint128(rest);
        stats[msg.sender].bought += 1;
        if (roy > 0) stats[rcv].earnedWei += uint128(roy);

        _transfer(seller, msg.sender, id); // also clears the listing (_update)
        emit Sold(id, seller, msg.sender, price);

        _pay(owner(), fee);
        _pay(rcv, roy);
        _pay(seller, rest);
    }

    function _unlist(uint256 id) private {
        delete priceOf[id];
        uint256 pos = _listedPos[id];
        if (pos != 0) {
            uint256 last = _listed[_listed.length - 1];
            _listed[pos - 1] = last;
            _listedPos[last] = pos;
            _listed.pop();
            delete _listedPos[id];
        }
        emit Unlisted(id);
    }

    function burn(uint256 id) external {
        _checkAuthorized(ownerOf(id), msg.sender, id);
        _burn(id);
        _resetTokenRoyalty(id);
    }

    // ============================================================== payments
    function _pay(address to, uint256 amount) private {
        if (amount == 0) return;
        (bool ok, ) = to.call{value: amount, gas: 50_000}("");
        if (!ok) {
            pendingWithdrawals[to] += amount;
            totalPendingWei += amount;
        }
    }

    function withdraw() external nonReentrant {
        uint256 a = pendingWithdrawals[msg.sender];
        if (a == 0) revert NothingToWithdraw();
        pendingWithdrawals[msg.sender] = 0;
        totalPendingWei -= a;
        (bool ok, ) = msg.sender.call{value: a}("");
        if (!ok) revert TransferFailed();
    }

    // ================================================================= admin
    function setSettings(uint256 fee, uint16 platformBps, uint32 maxBytes_, bool paused_) external onlyOwner {
        if (fee > MAX_MINT_FEE || platformBps > MAX_PLATFORM_BPS || maxBytes_ > 4 * MAX_CHUNK || maxBytes_ < 1_000) revert TooHigh();
        mintFee = fee;
        platformFeeBps = platformBps;
        maxBytes = maxBytes_;
        paused = paused_;
        emit SettingsChanged(fee, platformBps, maxBytes_, paused_);
    }

    /// @notice Moderation: hide a photo (the app and the metadata stop showing the image).
    function setHidden(uint256 id, bool hidden) external onlyOwner {
        _requireOwned(id);
        _pix[id].hidden = hidden;
        emit Hidden(id, hidden);
        emit MetadataUpdate(id);
    }

    /// @notice Sends ETH that was sent to the contract by mistake (never touches pending withdrawals).
    function sweep() external onlyOwner nonReentrant {
        uint256 bal = address(this).balance;
        if (bal <= totalPendingWei) revert NothingToWithdraw();
        (bool ok, ) = owner().call{value: bal - totalPendingWei}("");
        if (!ok) revert TransferFailed();
    }

    // ============================================================ overrides
    function _update(address to, uint256 tokenId, address auth) internal override returns (address from) {
        from = super._update(to, tokenId, auth);
        if (priceOf[tokenId] != 0) _unlist(tokenId);
    }

    function supportsInterface(bytes4 iid) public view override(ERC721Enumerable, ERC2981) returns (bool) {
        return iid == 0x49064906 || super.supportsInterface(iid);
    }

    // ================================================================= views
    function mimeType(uint8 m) public pure returns (string memory) {
        return m == 0 ? "image/jpeg" : m == 1 ? "image/webp" : m == 2 ? "image/png" : "image/gif";
    }

    /// @notice Raw image bytes (empty if hidden by the moderator).
    function imageData(uint256 id) public view returns (bytes memory data, string memory mime) {
        _requireOwned(id);
        Pix storage p = _pix[id];
        mime = mimeType(p.mime);
        if (p.hidden) return (data, mime);
        address[] storage c = p.chunks;
        if (c.length == 1) return (_load(c[0]), mime);
        for (uint256 i; i < c.length; ++i) data = bytes.concat(data, _load(c[i]));
    }

    function imageURI(uint256 id) public view returns (string memory) {
        (bytes memory data, string memory mime) = imageData(id);
        if (data.length == 0) return string.concat("data:image/svg+xml;base64,", Base64.encode(bytes(_placeholder("Hidden"))));
        return string.concat("data:", mime, ";base64,", Base64.encode(data));
    }

    function tokenURI(uint256 id) public view override returns (string memory) {
        _requireOwned(id);
        Pix storage p = _pix[id];
        (, uint256 roy) = royaltyInfo(id, 10_000);
        string memory attrs = string.concat(
            '[{"trait_type":"Creator","value":"', p.creator.toHexString(),
            '"},{"trait_type":"Format","value":"', mimeType(p.mime),
            '"},{"trait_type":"Size (bytes)","display_type":"number","value":', uint256(p.size).toString(),
            '},{"trait_type":"Likes","display_type":"number","value":', uint256(p.likes).toString(),
            '},{"trait_type":"Royalty %","display_type":"number","value":', (roy / 100).toString(),
            '},{"trait_type":"Storage","value":"100% on-chain (Base)"},{"trait_type":"Minted","display_type":"date","value":',
            uint256(p.created).toString(), "}]"
        );
        bytes memory json = abi.encodePacked(
            '{"name":"', p.title.escapeJSON(), " #", id.toString(),
            '","description":"', p.description.escapeJSON(),
            '","image":"', imageURI(id),
            '","external_url":"https://0xdonaldjtrump.github.io/pixbase/#/pix/', id.toString(),
            '","attributes":', attrs, "}"
        );
        return string.concat("data:application/json;base64,", Base64.encode(json));
    }

    function contractURI() external pure returns (string memory) {
        bytes memory json = abi.encodePacked(
            '{"name":"PixBase","description":"Photos minted as NFTs and stored 100% on the Base blockchain - no IPFS, no server. Mint yours at https://0xdonaldjtrump.github.io/pixbase/","image":"data:image/svg+xml;base64,',
            Base64.encode(bytes(_placeholder("PixBase"))),
            '","external_link":"https://0xdonaldjtrump.github.io/pixbase/"}'
        );
        return string.concat("data:application/json;base64,", Base64.encode(json));
    }

    function _placeholder(string memory label) private pure returns (string memory) {
        return string.concat(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0052ff"/><stop offset="1" stop-color="#00d4ff"/></linearGradient></defs><rect width="400" height="400" rx="48" fill="url(#g)"/><text x="200" y="215" font-family="sans-serif" font-size="44" font-weight="700" fill="#fff" text-anchor="middle">',
            label,
            "</text></svg>"
        );
    }

    function getPix(uint256 id) public view returns (PixView memory v) {
        Pix storage p = _pix[id];
        v.id = id;
        v.owner = _ownerOf(id);
        v.creator = p.creator;
        v.created = p.created;
        v.mime = p.mime;
        v.hidden = p.hidden;
        v.likes = p.likes;
        v.size = p.size;
        (, uint256 r) = royaltyInfo(id, 10_000);
        v.royaltyBps = uint96(r);
        v.price = priceOf[id];
        v.comments = _comments[id].length;
        v.title = p.title;
        v.description = p.description;
    }

    function getPixBatch(uint256[] calldata ids) external view returns (PixView[] memory list_) {
        list_ = new PixView[](ids.length);
        for (uint256 i; i < ids.length; ++i) list_[i] = getPix(ids[i]);
    }

    /// @notice Newest first. Burned tokens come back with owner = address(0).
    function latest(uint256 offset, uint256 limit) external view returns (PixView[] memory list_) {
        uint256 n = totalMinted;
        if (offset >= n) return list_;
        uint256 count = n - offset < limit ? n - offset : limit;
        list_ = new PixView[](count);
        for (uint256 i; i < count; ++i) list_[i] = getPix(n - offset - i);
    }

    function listedCount() external view returns (uint256) {
        return _listed.length;
    }

    function getListings(uint256 offset, uint256 limit) external view returns (PixView[] memory list_) {
        uint256 n = _listed.length;
        if (offset >= n) return list_;
        uint256 count = n - offset < limit ? n - offset : limit;
        list_ = new PixView[](count);
        for (uint256 i; i < count; ++i) list_[i] = getPix(_listed[n - 1 - offset - i]);
    }

    function tokensOf(address user) external view returns (uint256[] memory ids) {
        uint256 n = balanceOf(user);
        ids = new uint256[](n);
        for (uint256 i; i < n; ++i) ids[i] = tokenOfOwnerByIndex(user, i);
    }

    function createdBy(address user) external view returns (uint256[] memory) {
        return _created[user];
    }

    function getComments(uint256 id, uint256 offset, uint256 limit) external view returns (Comment[] memory list_) {
        Comment[] storage c = _comments[id];
        uint256 n = c.length;
        if (offset >= n) return list_;
        uint256 count = n - offset < limit ? n - offset : limit;
        list_ = new Comment[](count);
        for (uint256 i; i < count; ++i) list_[i] = c[n - 1 - offset - i]; // newest first
    }

    function info()
        external
        view
        returns (uint256 minted, uint256 supply, uint256 listed, uint256 volume, uint256 fee, uint16 platformBps, uint32 maxBytes_, bool paused_)
    {
        return (totalMinted, totalSupply(), _listed.length, volumeWei, mintFee, platformFeeBps, maxBytes, paused);
    }

    receive() external payable {}
}
