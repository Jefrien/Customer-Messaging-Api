CREATE TABLE `WhatsAppMessage` (
    `rowId` BIGINT NOT NULL AUTO_INCREMENT,
    `accountId` VARCHAR(64) NOT NULL,
    `phoneNumberId` VARCHAR(64) NOT NULL,
    `wamid` VARCHAR(512) COLLATE utf8mb4_bin NOT NULL,
    `origin` ENUM('CUSTOMER', 'WHATSAPP_BUSINESS_APP', 'CLOUD_API') NOT NULL,
    `type` VARCHAR(64) NOT NULL,
    `peerPhone` VARCHAR(32) NULL,
    `peerUserId` VARCHAR(128) NULL,
    `peerParentUserId` VARCHAR(128) NULL,
    `sentAt` DATETIME(3) NULL,
    `payload` JSON NOT NULL,
    `receivedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `wa_message_identity` (`accountId`, `phoneNumberId`, `wamid`),
    INDEX `wa_message_peer` (`accountId`, `phoneNumberId`, `peerUserId`, `sentAt`),
    INDEX `wa_message_phone` (`accountId`, `phoneNumberId`, `peerPhone`, `sentAt`),
    PRIMARY KEY (`rowId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `WhatsAppMessageStatus` (
    `rowId` BIGINT NOT NULL AUTO_INCREMENT,
    `accountId` VARCHAR(64) NOT NULL,
    `phoneNumberId` VARCHAR(64) NOT NULL,
    `wamid` VARCHAR(512) COLLATE utf8mb4_bin NOT NULL,
    `status` VARCHAR(64) NOT NULL,
    `occurredAt` DATETIME(3) NULL,
    `payload` JSON NOT NULL,
    `eventKey` CHAR(64) NOT NULL,
    `receivedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `WhatsAppMessageStatus_eventKey_key` (`eventKey`),
    INDEX `wa_status_message` (`accountId`, `phoneNumberId`, `wamid`, `occurredAt`),
    PRIMARY KEY (`rowId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `WhatsAppMessageChange` (
    `rowId` BIGINT NOT NULL AUTO_INCREMENT,
    `accountId` VARCHAR(64) NOT NULL,
    `phoneNumberId` VARCHAR(64) NOT NULL,
    `wamid` VARCHAR(512) COLLATE utf8mb4_bin NOT NULL,
    `originalWamid` VARCHAR(512) COLLATE utf8mb4_bin NOT NULL,
    `kind` ENUM('EDIT', 'REVOKE') NOT NULL,
    `occurredAt` DATETIME(3) NULL,
    `payload` JSON NOT NULL,
    `receivedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `wa_change_identity` (`accountId`, `phoneNumberId`, `wamid`),
    INDEX `wa_change_original` (`accountId`, `phoneNumberId`, `originalWamid`, `occurredAt`),
    PRIMARY KEY (`rowId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
