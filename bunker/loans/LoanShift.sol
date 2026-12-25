// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/**
 * Moves an Aave v3 loan, with its collateral, from the caller to a new Safe
 * whose only owner is `owner`. The owner signs nothing, so its key stays hidden.
 *
 * One transaction, signed by the old address:
 *  1. Borrow the debt from Morpho, free, for this transaction only.
 *  2. Repay the old address's loan with it.
 *  3. Send the old address's deposits to the Safe's address, before it exists.
 *  4. Create the Safe. During creation, and only then, it runs `prepare`:
 *     same eMode, deposits as collateral, borrow the same debt, pay it here.
 *     No module is added, so afterwards only the owner can act for the Safe.
 *  5. Morpho takes its money back.
 * If any step fails, the whole transaction fails and nothing moves.
 *
 * It has no owner and no storage, and holds nothing between transactions.
 * It moves only the caller's own position. Experimental: not audited.
 *
 * Reverts, so nothing moves, when Aave would refuse a new borrow of this size:
 * collateral with a loan-to-value of 0, a position above its loan-to-value but
 * not yet liquidated, a frozen debt reserve. Also when Morpho holds less of the
 * debt token than is owed (GHO today), and for loans in more than one asset.
 */
interface IERC20 {
    function balanceOf(address) external view returns (uint256);
    function approve(address, uint256) external returns (bool);
    function transferFrom(address, address, uint256) external returns (bool);
}
interface IPool {
    function repay(address asset, uint256 amount, uint256 mode, address onBehalfOf) external returns (uint256);
    function borrow(address asset, uint256 amount, uint256 mode, uint16 code, address onBehalfOf) external;
    function setUserUseReserveAsCollateral(address asset, bool use) external;
    function setUserEMode(uint8 category) external;
    function getUserEMode(address user) external view returns (uint256);
    function getUserAccountData(address user) external view returns (uint256, uint256, uint256, uint256, uint256, uint256);
    function getReserveAToken(address asset) external view returns (address);
    function getReserveVariableDebtToken(address asset) external view returns (address);
}
interface IMorpho {
    function flashLoan(address token, uint256 assets, bytes calldata data) external;
}
interface ISafeFactory {
    function createProxyWithNonce(address singleton, bytes memory initializer, uint256 salt) external returns (address);
    function proxyCreationCode() external pure returns (bytes memory);
}
interface ISafe {
    function setup(address[] calldata owners, uint256 threshold, address to, bytes calldata data,
        address fallbackHandler, address paymentToken, uint256 payment, address paymentReceiver) external;
}

contract LoanShift {
    // Ethereum mainnet. Safe 1.4.1 contracts, as Safe publishes them.
    IMorpho constant MORPHO = IMorpho(0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb);
    ISafeFactory constant FACTORY = ISafeFactory(0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67);
    address constant SINGLETON = 0x41675C099F32341bf84BFc5382aF534df5C7461a;
    address constant HANDLER = 0xfd0732Dc9E303f09fCEf3a7388Ad10A83459Ec99; // CompatibilityFallbackHandler
    IPool constant POOL = IPool(0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2); // Aave v3 Core
    address immutable SELF = address(this);

    struct Shift { address from; address owner; address debt; address[] collateral; uint256 salt; }

    /// Moves the caller's whole loan in `debt`, and all of `collateral`, to a new Safe owned by `owner`.
    function shift(address owner, address debt, address[] calldata collateral, uint256 salt)
        external returns (address safe)
    {
        // An unused address. A contract here could never act for the Safe.
        require(owner != address(0) && owner != msg.sender && owner != address(this) && owner.code.length == 0, "owner");
        for (uint256 i; i < collateral.length; i++)
            require(IERC20(POOL.getReserveAToken(collateral[i])).balanceOf(msg.sender) > 0, "empty collateral");
        Shift memory s = Shift(msg.sender, owner, debt, collateral, salt);
        IERC20 owed = IERC20(POOL.getReserveVariableDebtToken(debt));
        uint256 amount = owed.balanceOf(msg.sender);
        require(amount > 0, "no loan");
        safe = safeFor(s, amount);
        MORPHO.flashLoan(debt, amount, abi.encode(s, safe));
        (, uint256 debtLeft,,,,) = POOL.getUserAccountData(msg.sender);
        require(debtLeft == 0, "loan left"); // also no loan in another asset
    }

    function onMorphoFlashLoan(uint256 amount, bytes calldata data) external {
        require(msg.sender == address(MORPHO), "only Morpho");
        (Shift memory s, address safe) = abi.decode(data, (Shift, address));
        _approve(s.debt, address(POOL), amount);
        POOL.repay(s.debt, amount, 2, s.from);
        for (uint256 i; i < s.collateral.length; i++) {
            IERC20 aToken = IERC20(POOL.getReserveAToken(s.collateral[i]));
            require(aToken.transferFrom(s.from, safe, aToken.balanceOf(s.from)), "deposit");
        }
        require(FACTORY.createProxyWithNonce(SINGLETON, _initializer(s, amount), s.salt) == safe, "safe");
        _approve(s.debt, address(MORPHO), amount);
    }

    /// Runs inside the new Safe, once, while it is created. Never on its own.
    function prepare(address debt, uint256 amount, address[] memory collateral, uint8 mode) external {
        require(address(this) != SELF, "only in setup");
        if (mode != 0) POOL.setUserEMode(mode);
        for (uint256 i; i < collateral.length; i++) POOL.setUserUseReserveAsCollateral(collateral[i], true);
        POOL.borrow(debt, amount, 2, 0, address(this));
        _token(debt, abi.encodeWithSignature("transfer(address,uint256)", SELF, amount));
    }

    function _approve(address token, address to, uint256 amount) internal {
        _token(token, abi.encodeWithSignature("approve(address,uint256)", to, amount));
    }

    /// Calls a token. Accepts tokens that return nothing, such as USDT.
    function _token(address token, bytes memory data) internal {
        require(token.code.length > 0, "not a token");
        (bool ok, bytes memory back) = token.call(data);
        require(ok && (back.length == 0 || abi.decode(back, (bool))), "token");
    }

    /// The Safe this would create. Its address depends on the owner and the whole setup.
    function safeFor(Shift memory s, uint256 amount) public view returns (address) {
        bytes32 salt = keccak256(abi.encodePacked(keccak256(_initializer(s, amount)), s.salt));
        bytes32 code = keccak256(abi.encodePacked(FACTORY.proxyCreationCode(), uint256(uint160(SINGLETON))));
        return address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), address(FACTORY), salt, code)))));
    }

    function _initializer(Shift memory s, uint256 amount) internal view returns (bytes memory) {
        address[] memory owners = new address[](1);
        owners[0] = s.owner;
        uint8 mode = uint8(POOL.getUserEMode(s.from));
        bytes memory run = abi.encodeCall(this.prepare, (s.debt, amount, s.collateral, mode));
        return abi.encodeCall(ISafe.setup, (owners, 1, SELF, run, HANDLER, address(0), 0, address(0)));
    }
}
