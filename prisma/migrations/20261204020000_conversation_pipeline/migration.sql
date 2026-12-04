CREATE TABLE `ConversationPipelineEntry` (
    `threadKey` CHAR(64) NOT NULL,
    `accountId` VARCHAR(64) NOT NULL,
    `phoneNumberId` VARCHAR(64) NOT NULL,
    `peerPhone` VARCHAR(32) NULL,
    `peerUserId` VARCHAR(128) NULL,
    `stage` ENUM('NEW', 'IN_PROGRESS', 'QUOTED', 'WAITING_CUSTOMER', 'ORDER_DRAFT', 'WON', 'LOST') NOT NULL DEFAULT 'NEW',
    `lostReason` VARCHAR(32) NULL,
    `updatedBy` VARCHAR(16) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    INDEX `pipeline_stage_updated` (`stage`, `updatedAt`),
    PRIMARY KEY (`threadKey`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ConversationActivity` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `threadKey` CHAR(64) NOT NULL,
    `actor` VARCHAR(16) NOT NULL,
    `event` VARCHAR(64) NOT NULL,
    `summary` VARCHAR(512) NOT NULL,
    `details` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `conversation_activity_thread` (`threadKey`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
