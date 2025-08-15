import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { AnchorAmm } from "../target/types/anchor_amm";
import { 
  PublicKey, 
  SystemProgram, 
  Keypair,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  createMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  getAccount,
} from "@solana/spl-token";
import { assert } from "chai";

describe("anchor-amm", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  const program = anchor.workspace.AnchorAmm as Program<AnchorAmm>;
  
  // Test accounts
  let mintX: PublicKey;
  let mintY: PublicKey;
  let mintLp: PublicKey;
  let vaultX: PublicKey;
  let vaultY: PublicKey;
  let config: PublicKey;
  let userXAccount: PublicKey;
  let userYAccount: PublicKey;
  let userLpAccount: PublicKey;
  
  // Test keypairs
  const payer = Keypair.generate();
  const mintXAuthority = Keypair.generate();
  const mintYAuthority = Keypair.generate();
  
  // Constants
  const CONFIG_SEED = new anchor.BN(1);
  const FEE = 30; // 0.3%
  const DECIMALS = 6;
  const INITIAL_X_AMOUNT = 1000 * 10 ** DECIMALS;
  const INITIAL_Y_AMOUNT = 2000 * 10 ** DECIMALS;

  // Helper function to derive PDAs
  const deriveConfigPda = (seed: anchor.BN) => {
    return PublicKey.findProgramAddressSync(
      [Buffer.from("config"), seed.toArrayLike(Buffer, "le", 8)],
      program.programId
    );
  };

  const deriveLpMintPda = (configPubkey: PublicKey) => {
    return PublicKey.findProgramAddressSync(
      [Buffer.from("lp"), configPubkey.toBuffer()],
      program.programId
    );
  };

  before(async () => {
    // Airdrop SOL to payer
    const airdropSignature = await provider.connection.requestAirdrop(
      payer.publicKey, 
      10 * LAMPORTS_PER_SOL
    );
    
    const latestBlockhash = await provider.connection.getLatestBlockhash();
    await provider.connection.confirmTransaction({
      signature: airdropSignature,
      blockhash: latestBlockhash.blockhash,
      lastValidBlockHeight: latestBlockhash.lastValidBlockHeight,
    });

    // Create mint X
    mintX = await createMint(
      provider.connection,
      payer,
      mintXAuthority.publicKey,
      null,
      DECIMALS
    );

    // Create mint Y
    mintY = await createMint(
      provider.connection,
      payer,
      mintYAuthority.publicKey,
      null,
      DECIMALS
    );

    // Derive PDAs
    [config] = deriveConfigPda(CONFIG_SEED);
    [mintLp] = deriveLpMintPda(config);

    // Get vault addresses (associated token accounts)
    vaultX = anchor.utils.token.associatedAddress({
      mint: mintX,
      owner: config,
    });

    vaultY = anchor.utils.token.associatedAddress({
      mint: mintY,
      owner: config,
    });

    // Create user token accounts
    const userXAccountInfo = await getOrCreateAssociatedTokenAccount(
      provider.connection,
      payer,
      mintX,
      provider.wallet.publicKey
    );
    userXAccount = userXAccountInfo.address;

    const userYAccountInfo = await getOrCreateAssociatedTokenAccount(
      provider.connection,
      payer,
      mintY,
      provider.wallet.publicKey
    );
    userYAccount = userYAccountInfo.address;

    // Mint tokens to user
    await mintTo(
      provider.connection,
      payer,
      mintX,
      userXAccount,
      mintXAuthority,
      INITIAL_X_AMOUNT * 10
    );

    await mintTo(
      provider.connection,
      payer,
      mintY,
      userYAccount,
      mintYAuthority,
      INITIAL_Y_AMOUNT * 10
    );

    // Get user LP account address
    userLpAccount = anchor.utils.token.associatedAddress({
      mint: mintLp,
      owner: provider.wallet.publicKey,
    });
  });

  it("Initializes the AMM pool", async () => {
    const tx = await program.methods
      .initialize(CONFIG_SEED, FEE, null)
      .accountsStrict({
        initializer: provider.wallet.publicKey,
        mintX,
        mintY,
        mintLp,
        vaultX,
        vaultY,
        config,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    console.log("Initialize transaction:", tx);

    // Verify config account
    const configAccount = await program.account.config.fetch(config);
    assert.equal(configAccount.seed.toNumber(), CONFIG_SEED.toNumber());
    assert.equal(configAccount.fee, FEE);
    assert.equal(configAccount.mintX.toString(), mintX.toString());
    assert.equal(configAccount.mintY.toString(), mintY.toString());
    assert.equal(configAccount.locked, false);
  });

  it("Deposits initial liquidity", async () => {
    const lpAmount = new anchor.BN(Math.sqrt(INITIAL_X_AMOUNT * INITIAL_Y_AMOUNT));
    
    const tx = await program.methods
      .deposit(
        CONFIG_SEED,
        lpAmount,
        new anchor.BN(INITIAL_X_AMOUNT),
        new anchor.BN(INITIAL_Y_AMOUNT)
      )
      .accountsStrict({
        user: provider.wallet.publicKey,
        mintX,
        mintY,
        config,
        vaultX,
        vaultY,
        mintLp,
        userX: userXAccount,
        userY: userYAccount,
        userLp: userLpAccount,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    console.log("Initial deposit transaction:", tx);

    // Verify vault balances
    const vaultXAccount = await getAccount(provider.connection, vaultX);
    const vaultYAccount = await getAccount(provider.connection, vaultY);
    
    assert.equal(vaultXAccount.amount.toString(), INITIAL_X_AMOUNT.toString());
    assert.equal(vaultYAccount.amount.toString(), INITIAL_Y_AMOUNT.toString());

    // Verify LP tokens minted
    const userLpAccountInfo = await getAccount(provider.connection, userLpAccount);
    assert.isAbove(Number(userLpAccountInfo.amount), 0);
    console.log("LP tokens minted:", userLpAccountInfo.amount.toString());
  });

  it("Performs a swap from X to Y", async () => {
    const swapAmount = new anchor.BN(100 * 10 ** DECIMALS);
    const minOut = new anchor.BN(0);

    const vaultXBefore = await getAccount(provider.connection, vaultX);
    const vaultYBefore = await getAccount(provider.connection, vaultY);
    const userXBefore = await getAccount(provider.connection, userXAccount);
    const userYBefore = await getAccount(provider.connection, userYAccount);

    const tx = await program.methods
      .swap(
        CONFIG_SEED,
        swapAmount,
        true,
        minOut
      )
      .accountsStrict({
        user: provider.wallet.publicKey,
        mintX,
        mintY,
        mintLp,
        config,
        vaultX,
        vaultY,
        userX: userXAccount,
        userY: userYAccount,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    console.log("Swap X to Y transaction:", tx);

    const vaultXAfter = await getAccount(provider.connection, vaultX);
    const vaultYAfter = await getAccount(provider.connection, vaultY);
    const userXAfter = await getAccount(provider.connection, userXAccount);
    const userYAfter = await getAccount(provider.connection, userYAccount);

    // Verify X increased in vault, decreased for user
    assert.isAbove(Number(vaultXAfter.amount), Number(vaultXBefore.amount));
    assert.isBelow(Number(userXAfter.amount), Number(userXBefore.amount));
    
    // Verify Y decreased in vault, increased for user
    assert.isBelow(Number(vaultYAfter.amount), Number(vaultYBefore.amount));
    assert.isAbove(Number(userYAfter.amount), Number(userYBefore.amount));

    // Verify constant product (approximately, accounting for fees)
    const k_before = Number(vaultXBefore.amount) * Number(vaultYBefore.amount);
    const k_after = Number(vaultXAfter.amount) * Number(vaultYAfter.amount);
    assert.approximately(k_after, k_before, k_before * 0.01); // Within 1% due to fees

    console.log("Swap successful - Amount out:", 
      Number(userYAfter.amount) - Number(userYBefore.amount));
  });

  it("Performs a swap from Y to X", async () => {
    const swapAmount = new anchor.BN(50 * 10 ** DECIMALS);
    const minOut = new anchor.BN(0);

    const userXBefore = await getAccount(provider.connection, userXAccount);
    const userYBefore = await getAccount(provider.connection, userYAccount);

    const tx = await program.methods
      .swap(
        CONFIG_SEED,
        swapAmount,
        false,
        minOut
      )
      .accountsStrict({
        user: provider.wallet.publicKey,
        mintX,
        mintY,
        mintLp,
        config,
        vaultX,
        vaultY,
        userX: userXAccount,
        userY: userYAccount,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    console.log("Swap Y to X transaction:", tx);

    const userXAfter = await getAccount(provider.connection, userXAccount);
    const userYAfter = await getAccount(provider.connection, userYAccount);

    // Verify Y decreased for user
    assert.isBelow(Number(userYAfter.amount), Number(userYBefore.amount));
    
    // Verify X increased for user
    assert.isAbove(Number(userXAfter.amount), Number(userXBefore.amount));

    console.log("Swap successful - Amount out:", 
      Number(userXAfter.amount) - Number(userXBefore.amount));
  });

  it("Adds more liquidity", async () => {
    const lpAmount = new anchor.BN(100 * 10 ** DECIMALS);
    const maxX = new anchor.BN(200 * 10 ** DECIMALS);
    const maxY = new anchor.BN(400 * 10 ** DECIMALS);

    const userLpBefore = await getAccount(provider.connection, userLpAccount);

    const tx = await program.methods
      .deposit(
        CONFIG_SEED,
        lpAmount,
        maxX,
        maxY
      )
      .accountsStrict({
        user: provider.wallet.publicKey,
        mintX,
        mintY,
        config,
        vaultX,
        vaultY,
        mintLp,
        userX: userXAccount,
        userY: userYAccount,
        userLp: userLpAccount,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    console.log("Add liquidity transaction:", tx);

    const userLpAfter = await getAccount(provider.connection, userLpAccount);
    
    // Verify LP tokens increased
    assert.isAbove(Number(userLpAfter.amount), Number(userLpBefore.amount));
    console.log("Additional LP tokens received:", 
      Number(userLpAfter.amount) - Number(userLpBefore.amount));
  });

  it("Withdraws liquidity", async () => {
    const lpAmount = new anchor.BN(50 * 10 ** DECIMALS);
    const minX = new anchor.BN(0);
    const minY = new anchor.BN(0);

    const userXBefore = await getAccount(provider.connection, userXAccount);
    const userYBefore = await getAccount(provider.connection, userYAccount);
    const userLpBefore = await getAccount(provider.connection, userLpAccount);

    const tx = await program.methods
      .withdraw(
        CONFIG_SEED,
        lpAmount,
        minX,
        minY
      )
      .accountsStrict({
        user: provider.wallet.publicKey,
        mintX,
        mintY,
        userX: userXAccount,
        userY: userYAccount,
        config,
        mintLp,
        vaultX,
        vaultY,
        userLp: userLpAccount,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    console.log("Withdraw liquidity transaction:", tx);

    const userXAfter = await getAccount(provider.connection, userXAccount);
    const userYAfter = await getAccount(provider.connection, userYAccount);
    const userLpAfter = await getAccount(provider.connection, userLpAccount);

    // Verify LP tokens decreased
    assert.isBelow(Number(userLpAfter.amount), Number(userLpBefore.amount));
    
    // Verify user received tokens back
    assert.isAbove(Number(userXAfter.amount), Number(userXBefore.amount));
    assert.isAbove(Number(userYAfter.amount), Number(userYBefore.amount));

    console.log("Withdraw successful - X received:", 
      Number(userXAfter.amount) - Number(userXBefore.amount));
    console.log("Withdraw successful - Y received:", 
      Number(userYAfter.amount) - Number(userYBefore.amount));
  });

  it("Tests slippage protection", async () => {
    const swapAmount = new anchor.BN(100 * 10 ** DECIMALS);
    const minOut = new anchor.BN(10000 * 10 ** DECIMALS);

    try {
      await program.methods
        .swap(
          CONFIG_SEED,
          swapAmount,
          true,
          minOut
        )
        .accountsStrict({
          user: provider.wallet.publicKey,
          mintX,
          mintY,
          mintLp,
          config,
          vaultX,
          vaultY,
          userX: userXAccount,
          userY: userYAccount,
          tokenProgram: TOKEN_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .rpc();
      
      assert.fail("Should have failed due to slippage");
    } catch (error) {
      console.log("Error caught:", error.toString());
      const errorStr = error.toString();
      assert.isTrue(
        errorStr.includes("SlippageExceeded") || errorStr.includes("CurveError"),
        "Expected slippage or curve error"
      );
      console.log("Slippage protection working correctly");
    }
  });
});