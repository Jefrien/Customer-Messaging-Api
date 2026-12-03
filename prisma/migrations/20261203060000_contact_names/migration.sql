CREATE TABLE `WhatsAppContact` (
    `threadKey` CHAR(64) NOT NULL,
    `accountId` VARCHAR(64) NOT NULL,
    `phoneNumberId` VARCHAR(64) NOT NULL,
    `peerPhone` VARCHAR(32) NULL,
    `peerUserId` VARCHAR(128) NULL,
    `metaName` VARCHAR(160) NULL,
    `customName` VARCHAR(160) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    INDEX `wa_contact_phone`(`accountId`, `phoneNumberId`, `peerPhone`),
    INDEX `wa_contact_user`(`accountId`, `phoneNumberId`, `peerUserId`),
    PRIMARY KEY (`threadKey`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
