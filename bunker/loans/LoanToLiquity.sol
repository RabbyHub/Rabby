// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/**
 * Turns an Aave v3 loan (USDC borrowed against WETH) into a Liquity V2 loan
 * owned by `owner`. The owner signs nothing, so its key stays hidden, and no
 * contract holds the new loan: its NFT goes straight to `owner`.
 *
 * One transaction, signed by the old address:
 *  1. Borrow the USDC debt from Morpho, free, for this transaction only.
 *  2. Repay the old address's Aave loan, take its aWETH, withdraw the WETH.
 *  3. Open a Liquity loan for `owner` with that WETH. No managers, no delegate.
 *  4. Sell the new BOLD for USDC in Liquity's official Curve pool.
 *  5. Morpho takes its USDC back. USDC left over goes to `owner`.
 * If any step fails, the whole transaction fails and nothing moves.
 *
 * It has no owner and no storage, and holds nothing between transactions.
 * It moves only the caller's own position. Experimental: not audited.
 * Send it through a private relay: the swap is open to front-running, and
 * `minSpare` limits what that can take.
 */
interface IERC20 {
    function balanceOf(address) external view returns (uint256);
    function approve(address, uint256) external returns (bool);
    function transfer(address, uint256) external returns (bool);
    function transferFrom(address, address, uint256) external returns (bool);
}
interface IPool {
    function getUserAccountData(address user) external view returns (uint256, uint256, uint256, uint256, uint256, uint256);
    function repay(address asset, uint256 amount, uint256 mode, address onBehalfOf) external returns (uint256);
    function withdraw(address asset, uint256 amount, address to) external returns (uint256);
}
interface IMorpho {
    function flashLoan(address token, uint256 assets, bytes calldata data) external;
}
interface IBorrowerOperations {
    function openTrove(address owner, uint256 ownerIndex, uint256 collAmount, uint256 boldAmount, uint256 upperHint,
        uint256 lowerHint, uint256 annualInterestRate, uint256 maxUpfrontFee, address addManager,
        address removeManager, address receiver) external returns (uint256);
}
interface ICurve {
    function exchange(int128 i, int128 j, uint256 dx, uint256 minDy) external returns (uint256);
}
interface INft {
    function ownerOf(uint256) external view returns (address);
}

contract LoanToLiquity {
    // Ethereum mainnet. Aave Core market, Liquity V2 WETH branch (liquity/bold addresses/1.json).
    IMorpho constant MORPHO = IMorpho(0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb);
    IPool constant AAVE = IPool(0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2);
    IERC20 constant USDC = IERC20(0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48);
    IERC20 constant USDC_DEBT = IERC20(0x72E95b8931767C79bA4EeE721354d6E99a61D004);
    IERC20 constant WETH = IERC20(0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2);
    IERC20 constant A_WETH = IERC20(0x4d5F47FA6A74757f35C14fD3a6Ef8E3C9BC514E8);
    IERC20 constant BOLD = IERC20(0x6440f144b7e50D6a8439336510312d2F54beB01D);
    IBorrowerOperations constant LIQUITY = IBorrowerOperations(0x372ABD1810eAF23Cb9D941BbE7596DFb2c46BC65);
    INft constant TROVES = INft(0x1A0FC0b843aFD9140267D25d4E575Cb37a838013);
    ICurve constant CURVE = ICurve(0xEFc6516323FbD28e80B85A497B65A86243a54B3E); // coin 0 BOLD, coin 1 USDC
    uint256 constant GAS_COMPENSATION = 0.0375 ether; // Liquity keeps it as a deposit, paid in WETH

    struct Order { address from; address owner; uint256 ownerIndex; uint256 bold; uint256 minSpare; uint256 rate; uint256 maxFee; }

    /**
     * `bold`: how much BOLD to borrow, enough to buy back the USDC debt (Curve get_dx, plus a margin).
     * `minSpare`: the least USDC the swap must leave over, so front-running cannot take the margin.
     * `rate`: the yearly interest rate, 1e18 = 100%. `maxFee`: the most Liquity's upfront fee may be.
     * `index`: any number; it is mixed with the caller, so nobody else can take this loan's id first.
     */
    function convert(address owner, uint256 index, uint256 bold, uint256 minSpare, uint256 rate, uint256 maxFee,
        uint256 deadline) external returns (uint256 troveId)
    {
        require(block.timestamp <= deadline, "late");
        // An unused address. A contract here could never manage the loan.
        require(owner != address(0) && owner != msg.sender && owner != address(this) && owner.code.length == 0, "owner");
        uint256 debt = USDC_DEBT.balanceOf(msg.sender);
        require(debt > 0, "no loan");
        uint256 ownerIndex = uint256(keccak256(abi.encode(msg.sender, index)));
        troveId = uint256(keccak256(abi.encode(address(this), owner, ownerIndex)));
        MORPHO.flashLoan(address(USDC), debt,
            abi.encode(Order(msg.sender, owner, ownerIndex, bold, minSpare, rate, maxFee)));
        (, uint256 debtLeft,,,,) = AAVE.getUserAccountData(msg.sender);
        require(debtLeft == 0, "loan left"); // also no loan in another asset
        require(TROVES.ownerOf(troveId) == owner, "trove");
    }

    function onMorphoFlashLoan(uint256 debt, bytes calldata data) external {
        require(msg.sender == address(MORPHO), "only Morpho");
        Order memory o = abi.decode(data, (Order));
        USDC.approve(address(AAVE), debt);
        AAVE.repay(address(USDC), debt, 2, o.from);
        require(A_WETH.transferFrom(o.from, address(this), A_WETH.balanceOf(o.from)), "deposit");
        uint256 coll = AAVE.withdraw(address(WETH), type(uint256).max, address(this));
        require(coll > GAS_COMPENSATION, "too small");
        WETH.approve(address(LIQUITY), coll);
        LIQUITY.openTrove(o.owner, o.ownerIndex, coll - GAS_COMPENSATION, o.bold, 0, 0, o.rate, o.maxFee,
            address(0), address(0), address(0));
        BOLD.approve(address(CURVE), o.bold);
        CURVE.exchange(0, 1, o.bold, debt + o.minSpare); // reverts if it gives less
        uint256 spare = USDC.balanceOf(address(this)) - debt;
        if (spare > 0) require(USDC.transfer(o.owner, spare), "spare");
        USDC.approve(address(MORPHO), debt);
    }
}
