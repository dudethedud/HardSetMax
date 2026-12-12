-- CreateTable
CREATE TABLE "EconomyAccount" (
    "userId" TEXT NOT NULL,
    "balance" BIGINT NOT NULL DEFAULT 0,
    "lastDailyAt" TIMESTAMP(3),
    "dailyStreak" INTEGER NOT NULL DEFAULT 0,
    "lastWorkAt" TIMESTAMP(3),
    "shifts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EconomyAccount_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "EconomySettings" (
    "guildId" TEXT NOT NULL,
    "casinoChannelId" TEXT,
    "leaderboardChannelId" TEXT,
    "leaderboardMessageId" TEXT,
    "currencyName" TEXT NOT NULL DEFAULT 'pawcoins',
    "currencyEmoji" TEXT NOT NULL DEFAULT '🪙',

    CONSTRAINT "EconomySettings_pkey" PRIMARY KEY ("guildId")
);

-- CreateTable
CREATE TABLE "BlackjackGame" (
    "id" SERIAL NOT NULL,
    "userId" TEXT NOT NULL,
    "bet" BIGINT NOT NULL,
    "deck" TEXT NOT NULL,
    "player" TEXT NOT NULL,
    "dealer" TEXT NOT NULL,
    "finished" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BlackjackGame_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EconomyAccount_balance_idx" ON "EconomyAccount"("balance");

-- CreateIndex
CREATE INDEX "BlackjackGame_userId_finished_idx" ON "BlackjackGame"("userId", "finished");
