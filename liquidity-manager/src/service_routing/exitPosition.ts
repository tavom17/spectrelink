import { FastifyInstance } from "fastify"
import { connection } from "../connection"
import { buildExitInstructions } from "../service_functionality/meteora"
import {
  getWalletPublicKey, signWithWalletApp, sendAndConfirm,
  compileWithComputeBudget, measureComputeUnits,
} from "../service_functionality/bundleFunctions"
import { EXIT_PRIORITY_MICROLAMPORTS, SIMULATION_CU_LIMIT, CU_SAFETY_MULTIPLIER } from "../config"

export async function exitRoutes(fastify: FastifyInstance) {
  fastify.post('/exit', async (request, reply) => {
    const userId = request.headers['x-user-id'] as string
    const { poolAddress, positionAddress, positionNftMint, fundingWalletId } =
      request.body as { poolAddress: string, positionAddress: string, positionNftMint: string, fundingWalletId: string }

    if(!userId)
      return reply.status(400).send({ error: "BAD_REQUEST", message: "Missing user identity" })
    if(!poolAddress || !positionAddress || !positionNftMint || !fundingWalletId)
      return reply.status(400).send({ error: "BAD_REQUEST", message: "poolAddress, positionAddress, positionNftMint and fundingWalletId are required" })

    try {
      //public key only — wallet-app signs; /sign rejects the call if this wallet isn't the user's
      const fundingPublicKey = await getWalletPublicKey(fundingWalletId)
      const latest = await connection.getLatestBlockhash('confirmed')

      const instructions = await buildExitInstructions(poolAddress, positionAddress, positionNftMint, fundingPublicKey)

      //measure, then pay priority only on what's used (+20%)
      const unitsConsumed = await measureComputeUnits(
        connection, fundingPublicKey, instructions, latest.blockhash, SIMULATION_CU_LIMIT, EXIT_PRIORITY_MICROLAMPORTS
      )
      const tx = compileWithComputeBudget(
        fundingPublicKey, instructions, latest.blockhash, Math.ceil(unitsConsumed * CU_SAFETY_MULTIPLIER), EXIT_PRIORITY_MICROLAMPORTS
      )

      const bytes = tx.serialize()
      if(bytes.length > 1232)
        throw new Error(`Exit transaction too large: ${bytes.length} bytes`)

      const signed = await signWithWalletApp(userId, [fundingPublicKey], Buffer.from(bytes).toString('base64'))
      const exitTxSig = await sendAndConfirm(connection, signed, latest.blockhash, latest.lastValidBlockHeight)

      //same response field as before — the frontend keeps working
      return reply.status(200).send({ exitTxSig })
    } catch (error) {
      request.log.error(error)
      return reply.status(500).send({ error: "EXIT_FAILED", message: "Failed to exit position" })
    }
  })
}