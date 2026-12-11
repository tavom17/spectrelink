import {PublicKey, TransactionInstruction } from "@solana/web3.js";
import BN from "bn.js"
import {
  CpAmm, SwapMode, derivePositionNftAccount,
  getCurrentPoint, getTokenProgram,unwrapSOLInstruction
} from "@meteora-ag/cp-amm-sdk";
import { connection } from "../connection"   //shared — one Connection per service


//wrapped SOL mint — fixed address, no package needed
const NATIVE_MINT = new PublicKey("So11111111111111111111111111111111111111112")

//legacy Token program — WSOL's program; used only to recognize the SDK's own unwrap
const WSOL_TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA")
const CLOSE_ACCOUNT_INSTRUCTION = 9

const cpAmm = new CpAmm(connection)


//remove all liquidity (+ unwrap WSOL if the SDK doesn't already) — owner signs via /sign
//token programs come from the pool state, per side: Token-2022 mint + legacy WSOL both work
export async function buildExitInstructions(
  poolAddress: string,
  positionAddress: string,
  positionNftMint: string,
  ownerPublicKey: string
): Promise<TransactionInstruction[]> {

  const owner = new PublicKey(ownerPublicKey)
  const pool = new PublicKey(poolAddress)
  const poolState = await cpAmm.fetchPoolState(pool)
  const currentPoint = await getCurrentPoint(connection, poolState.activationType)

  const removeTx = await cpAmm.removeAllLiquidity({
    owner,
    position: new PublicKey(positionAddress),
    pool,
    positionNftAccount: derivePositionNftAccount(new PublicKey(positionNftMint)),
    tokenAAmountThreshold: new BN(0),     //no minimums yet — sandwich risk on pools with real volume
    tokenBAmountThreshold: new BN(0),
    tokenAMint: poolState.tokenAMint,
    tokenBMint: poolState.tokenBMint,
    tokenAVault: poolState.tokenAVault,
    tokenBVault: poolState.tokenBVault,
    tokenAProgram: getTokenProgram(poolState.tokenAFlag),
    tokenBProgram: getTokenProgram(poolState.tokenBFlag),
    vestings: [],
    currentPoint,
  })

  //the SDK may already unwrap WSOL (close the WSOL account) at the end of its instructions —
  //adding a second close on an already-closed account fails the whole tx
  const sdkAlreadyUnwraps = removeTx.instructions.some(ix =>
    ix.programId.equals(WSOL_TOKEN_PROGRAM) && ix.data[0] === CLOSE_ACCOUNT_INSTRUCTION
  )
  if(sdkAlreadyUnwraps)
    return removeTx.instructions

  const unwrapIx = await unwrapSOLInstruction(owner)
  return unwrapIx ? [...removeTx.instructions, unwrapIx] : removeTx.instructions
}

//fails fast on a wrong pool — before any wallet spends anything
export async function assertSolPairedPool(poolAddress: string){
  const poolState = await cpAmm.fetchPoolState(new PublicKey(poolAddress))
  if(!poolState.tokenAMint.equals(NATIVE_MINT) && !poolState.tokenBMint.equals(NATIVE_MINT))
    throw new Error("POOL_NOT_SOL_PAIRED")
}

//SOL → token swap instructions for one wallet — no signing, no sending
//caller compiles, wallet-app signs, caller sends
export async function buildBuyInstructions(
  walletPublicKey: string,
  poolAddress: string,
  amountInLamports: bigint,
  slippagePercent: number
){
  const payer = new PublicKey(walletPublicKey)
  const pool = new PublicKey(poolAddress)
  const poolState = await cpAmm.fetchPoolState(pool)

  //which side of the pool is SOL
  const solIsA = poolState.tokenAMint.equals(NATIVE_MINT)
  const solIsB = poolState.tokenBMint.equals(NATIVE_MINT)
  if(!solIsA && !solIsB)
    throw new Error("POOL_NOT_SOL_PAIRED")

  const outputTokenMint = solIsA ? poolState.tokenBMint : poolState.tokenAMint
  const tokenAProgram = getTokenProgram(poolState.tokenAFlag)
  const tokenBProgram = getTokenProgram(poolState.tokenBFlag)

  //decimals straight from the RPC — works for Token and Token-2022, no spl-token import
  const [supplyA, supplyB, currentPoint] = await Promise.all([
    connection.getTokenSupply(poolState.tokenAMint),
    connection.getTokenSupply(poolState.tokenBMint),
    getCurrentPoint(connection, poolState.activationType),
  ])

  //BN at the SDK boundary only — bigint → string → BN, never through Number
  const amountIn = new BN(amountInLamports.toString())

  const quote = cpAmm.getQuote2({
    inputTokenMint: NATIVE_MINT,
    poolState,
    currentPoint,
    amountIn,
    slippage: slippagePercent,
    swapMode: SwapMode.ExactIn,
    tokenADecimal: supplyA.value.decimals,
    tokenBDecimal: supplyB.value.decimals,
    hasReferral: false,
  })

  const tx = await cpAmm.swap2({
    payer,
    pool,
    inputTokenMint: NATIVE_MINT,
    outputTokenMint,
    tokenAMint: poolState.tokenAMint,
    tokenBMint: poolState.tokenBMint,
    tokenAVault: poolState.tokenAVault,
    tokenBVault: poolState.tokenBVault,
    tokenAProgram,
    tokenBProgram,
    referralTokenAccount: null,
    poolState,
    swapMode: SwapMode.ExactIn,
    amountIn,
    minimumAmountOut: quote.minimumAmountOut!,
  })

  return {
    instructions: tx.instructions,
    minimumOut: quote.minimumAmountOut!.toString(),
    outputTokenMint: outputTokenMint.toBase58(),
  }
}