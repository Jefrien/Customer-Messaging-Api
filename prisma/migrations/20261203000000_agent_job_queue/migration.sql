CREATE TABLE `AgentThread` (
    `threadKey` CHAR(64) NOT NULL,
    PRIMARY KEY (`threadKey`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `AgentJob` (
    `messageRowId` BIGINT NOT NULL,
    `threadKey` CHAR(64) NOT NULL,
    `availableAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `leaseToken` CHAR(36) NULL,
    `finishedAt` DATETIME(3) NULL,
    `failedAt` DATETIME(3) NULL,
    INDEX `agent_job_ready` (`finishedAt`, `availableAt`, `messageRowId`),
    INDEX `agent_job_thread` (`threadKey`, `finishedAt`, `messageRowId`),
    PRIMARY KEY (`messageRowId`),
    CONSTRAINT `AgentJob_messageRowId_fkey` FOREIGN KEY (`messageRowId`)
        REFERENCES `WhatsAppMessage`(`rowId`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
