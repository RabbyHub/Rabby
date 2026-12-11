// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// Test tokens only. `mode` selects one of the ways real tokens misbehave.
contract Token20 {
    enum Mode { Normal, ReturnsFalse, Paused, Fee, LiesInCall, NoReturn, LeavesOne }
    Mode public mode;
    mapping(address => uint256) public balanceOf;
    event Transfer(address indexed from, address indexed to, uint256 value);
    constructor(uint256 supply, Mode m) { balanceOf[msg.sender] = supply; mode = m; }
    function set(Mode m) external { mode = m; }
    function pull(address from, uint256 v) external { balanceOf[from] -= v; balanceOf[msg.sender] += v; } // an approved spender
    function transfer(address to, uint256 v) external returns (bool) {
        if (mode == Mode.ReturnsFalse) return false;
        // True when simulated (no gas price), false when really mined.
        if (mode == Mode.LiesInCall) return tx.gasprice == 0;
        require(mode != Mode.Paused, "paused");
        if (mode == Mode.LeavesOne && v == balanceOf[msg.sender]) v -= 1; // rounding, like stETH
        balanceOf[msg.sender] -= v;
        balanceOf[to] += mode == Mode.Fee ? v - v / 100 : v;
        emit Transfer(msg.sender, to, v);
        if (mode == Mode.NoReturn) assembly { return(0, 0) }
        return true;
    }
}

contract Nft721 {
    mapping(uint256 => address) public ownerOf;
    constructor(uint256 id) { ownerOf[id] = msg.sender; }
    function safeTransferFrom(address from, address to, uint256 id) external {
        require(msg.sender == from && ownerOf[id] == from && to.code.length == 0);
        ownerOf[id] = to;
    }
}

contract Nft1155 {
    mapping(address => mapping(uint256 => uint256)) public balanceOf;
    constructor(uint256 id, uint256 n) { balanceOf[msg.sender][id] = n; }
    function safeTransferFrom(address from, address to, uint256 id, uint256 n, bytes calldata data) external {
        require(msg.sender == from && to.code.length == 0 && data.length == 0);
        balanceOf[from][id] -= n;
        balanceOf[to][id] += n;
    }
}
