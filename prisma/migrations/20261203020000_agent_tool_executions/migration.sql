CREATE TABLE `AgentToolExecution` (
    `jobId` BIGINT NOT NULL,
    `action` VARCHAR(64) NOT NULL,
    `threadKey` CHAR(64) NOT NULL,
    `state` ENUM('SENDING', 'ACCEPTED', 'REJECTED', 'UNKNOWN', 'SUPPRESSED') NOT NULL,
    `providerWamid` VARCHAR(512) NULL,
    `providerCode` INTEGER NULL,
    `outgoingRowId` BIGINT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    UNIQUE INDEX `AgentToolExecution_outgoingRowId_key` (`outgoingRowId`),
    INDEX `agent_tool_recent` (`threadKey`, `action`, `state`, `createdAt`),
    PRIMARY KEY (`jobId`, `action`),
    CONSTRAINT `AgentToolExecution_jobId_fkey` FOREIGN KEY (`jobId`)
        REFERENCES `AgentJob`(`messageRowId`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `AgentToolExecution_outgoingRowId_fkey` FOREIGN KEY (`outgoingRowId`)
        REFERENCES `WhatsAppMessage`(`rowId`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
