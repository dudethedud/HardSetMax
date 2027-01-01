-- CreateTable
CREATE TABLE "BumpSettings" (
    "guildId" TEXT NOT NULL,
    "channelId" TEXT,
    "pingRoleId" TEXT,
    "nextAt" TIMESTAMP(3),
    "quick" BOOLEAN NOT NULL DEFAULT false,
    "quickLeft" INTEGER,
    "quickTotal" INTEGER,

    CONSTRAINT "BumpSettings_pkey" PRIMARY KEY ("guildId")
);
