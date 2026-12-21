-- CreateTable
CREATE TABLE "CcUser" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailVerified" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CcUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CcProfile" (
    "userId" TEXT NOT NULL,
    "publicData" JSONB NOT NULL DEFAULT '{}',
    "privateData" JSONB NOT NULL DEFAULT '{}',
    "favorites" JSONB NOT NULL DEFAULT '{}',
    "lastSignInAt" TIMESTAMPTZ(3),

    CONSTRAINT "CcProfile_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "CcSession" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ipAddress" TEXT,
    "userAgent" TEXT,

    CONSTRAINT "CcSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CcAccount" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accessToken" TEXT,
    "refreshToken" TEXT,
    "idToken" TEXT,
    "accessTokenExpiresAt" TIMESTAMPTZ(3),
    "refreshTokenExpiresAt" TIMESTAMPTZ(3),
    "scope" TEXT,
    "password" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CcAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CcVerification" (
    "id" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CcVerification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CcRateLimit" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "lastRequest" BIGINT NOT NULL,

    CONSTRAINT "CcRateLimit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CcUser_email_key" ON "CcUser"("email");

-- CreateIndex
CREATE UNIQUE INDEX "CcSession_token_key" ON "CcSession"("token");

-- CreateIndex
CREATE INDEX "CcSession_userId_idx" ON "CcSession"("userId");

-- CreateIndex
CREATE INDEX "CcSession_expiresAt_idx" ON "CcSession"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "CcAccount_providerId_accountId_key" ON "CcAccount"("providerId", "accountId");

-- CreateIndex
CREATE UNIQUE INDEX "CcAccount_userId_providerId_key" ON "CcAccount"("userId", "providerId");

-- CreateIndex
CREATE INDEX "CcVerification_identifier_idx" ON "CcVerification"("identifier");

-- CreateIndex
CREATE INDEX "CcVerification_expiresAt_idx" ON "CcVerification"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "CcRateLimit_key_key" ON "CcRateLimit"("key");

-- AddForeignKey
ALTER TABLE "CcProfile" ADD CONSTRAINT "CcProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "CcUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CcSession" ADD CONSTRAINT "CcSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "CcUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CcAccount" ADD CONSTRAINT "CcAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "CcUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
