CREATE TABLE `AgentReply` (
    `jobId` BIGINT NOT NULL,
    `state` ENUM('SENDING', 'ACCEPTED', 'REJECTED', 'UNKNOWN', 'SUPPRESSED') NOT NULL,
    `outgoingRowId` BIGINT NULL,
    `providerWamid` VARCHAR(512) NULL,
    `providerCode` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    UNIQUE INDEX `AgentReply_outgoingRowId_key` (`outgoingRowId`),
    PRIMARY KEY (`jobId`),
    CONSTRAINT `AgentReply_jobId_fkey` FOREIGN KEY (`jobId`)
        REFERENCES `AgentJob`(`messageRowId`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `AgentReply_outgoingRowId_fkey` FOREIGN KEY (`outgoingRowId`)
        REFERENCES `WhatsAppMessage`(`rowId`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
