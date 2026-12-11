// config.ts — the values
import { reserveConfig } from "./interfaces";

//per-slave reserve inputs — rent values are fetched at runtime, never hardcoded
export const RESERVE_CONFIG: reserveConfig = {
    txHeadroom: 5,
    baseFeePerTx: 5_000n,
    priorityFeePerTx: 10_000n,
    tipPerTx: 1_000_000n,
};

export const EXIT_PRIORITY_MICROLAMPORTS = 100_000;

//20 transfers ≈ 1,220 bytes with compute budget ixs — 18 leaves margin under the 1,232 limit
export const MAX_TRANSFERS_PER_TX = 18;
export const DISTRIBUTION_PRIORITY_MICROLAMPORTS = 50_000;
export const TOKEN_ACCOUNT_SIZE = 165;

export const SWAP_SLIPPAGE_PERCENT = 2;
export const BUY_PRIORITY_MICROLAMPORTS = 100_000;
export const CU_SAFETY_MULTIPLIER = 1.2;
export const SIMULATION_CU_LIMIT = 1_400_000;

export const WITHDRAW_PRIORITY_MICROLAMPORTS = 50_000;
export const BASE_FEE_PER_SIGNATURE = 5_000n;