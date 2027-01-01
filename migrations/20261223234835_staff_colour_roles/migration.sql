-- CreateTable
CREATE TABLE "StaffRoleSettings" (
    "guildId" TEXT NOT NULL,
    "staffRoleId" TEXT,

    CONSTRAINT "StaffRoleSettings_pkey" PRIMARY KEY ("guildId")
);

-- CreateTable
CREATE TABLE "StaffColourRole" (
    "userId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffColourRole_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE UNIQUE INDEX "StaffColourRole_roleId_key" ON "StaffColourRole"("roleId");
