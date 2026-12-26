-- CreateTable
CREATE TABLE "RepSettings" (
    "guildId" TEXT NOT NULL,
    "roleId" TEXT,
    "perks" TEXT,

    CONSTRAINT "RepSettings_pkey" PRIMARY KEY ("guildId")
);

-- CreateTable
CREATE TABLE "RepMember" (
    "userId" TEXT NOT NULL,
    "lastGuideAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RepMember_pkey" PRIMARY KEY ("userId")
);
