CREATE INDEX `wa_message_origin_received` ON `WhatsAppMessage` (`origin`, `receivedAt`);
CREATE INDEX `wa_message_phone_origin_sent` ON `WhatsAppMessage` (`phoneNumberId`, `origin`, `sentAt`);
CREATE INDEX `wa_message_origin_sent` ON `WhatsAppMessage` (`origin`, `sentAt`);

CREATE TABLE `WhatsAppMarketingConsent` (
  `threadKey` CHAR(64) NOT NULL,
  `optedIn` BOOLEAN NOT NULL DEFAULT false,
  `source` VARCHAR(240) NULL,
  `updatedBy` VARCHAR(254) NOT NULL,
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`threadKey`),
  INDEX `wa_marketing_consent_opted_in` (`optedIn`, `updatedAt`),
  CONSTRAINT `WhatsAppMarketingConsent_threadKey_fkey` FOREIGN KEY (`threadKey`) REFERENCES `WhatsAppContact` (`threadKey`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `CustomerSegment` (
  `id` CHAR(36) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `description` VARCHAR(500) NULL,
  `criteria` JSON NOT NULL,
  `createdBy` VARCHAR(254) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`), INDEX `customer_segment_updated` (`updatedAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `WhatsAppTemplate` (
  `id` VARCHAR(100) NOT NULL,
  `name` VARCHAR(255) NOT NULL,
  `language` VARCHAR(32) NOT NULL,
  `category` VARCHAR(32) NOT NULL,
  `status` VARCHAR(32) NOT NULL,
  `quality` VARCHAR(32) NULL,
  `components` JSON NOT NULL,
  `syncedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`), INDEX `wa_template_status_category` (`status`, `category`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `WhatsAppCampaign` (
  `id` CHAR(36) NOT NULL,
  `name` VARCHAR(160) NOT NULL,
  `templateId` VARCHAR(100) NOT NULL,
  `segmentId` CHAR(36) NOT NULL,
  `status` ENUM('DRAFT','SCHEDULED','RUNNING','PAUSED','COMPLETED','CANCELLED') NOT NULL DEFAULT 'DRAFT',
  `variables` JSON NOT NULL,
  `scheduledAt` DATETIME(3) NULL,
  `startedAt` DATETIME(3) NULL,
  `completedAt` DATETIME(3) NULL,
  `lastSentAt` DATETIME(3) NULL,
  `sentCount` INTEGER NOT NULL DEFAULT 0,
  `failedCount` INTEGER NOT NULL DEFAULT 0,
  `deliveredCount` INTEGER NOT NULL DEFAULT 0,
  `respondedCount` INTEGER NOT NULL DEFAULT 0,
  `convertedCount` INTEGER NOT NULL DEFAULT 0,
  `attributedRevenue` INTEGER NOT NULL DEFAULT 0,
  `costPerMessageCents` INTEGER NOT NULL DEFAULT 0,
  `createdBy` VARCHAR(254) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`), INDEX `wa_campaign_due` (`status`, `scheduledAt`), INDEX `wa_campaign_segment` (`segmentId`, `createdAt`),
  CONSTRAINT `WhatsAppCampaign_templateId_fkey` FOREIGN KEY (`templateId`) REFERENCES `WhatsAppTemplate` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `WhatsAppCampaign_segmentId_fkey` FOREIGN KEY (`segmentId`) REFERENCES `CustomerSegment` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `WhatsAppCampaignRecipient` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `campaignId` CHAR(36) NOT NULL,
  `threadKey` CHAR(64) NOT NULL,
  `phoneNumberId` VARCHAR(64) NOT NULL,
  `peerPhone` VARCHAR(32) NULL,
  `peerUserId` VARCHAR(128) NULL,
  `status` ENUM('READY','SENDING','SENT','FAILED','SUPPRESSED') NOT NULL DEFAULT 'READY',
  `attempts` INTEGER NOT NULL DEFAULT 0,
  `leaseToken` CHAR(36) NULL,
  `providerWamid` VARCHAR(512) NULL,
  `providerCode` INTEGER NULL,
  `error` VARCHAR(500) NULL,
  `sentAt` DATETIME(3) NULL,
  `deliveryStatus` VARCHAR(32) NULL,
  `deliveredAt` DATETIME(3) NULL,
  `respondedAt` DATETIME(3) NULL,
  `attributedRevenue` INTEGER NOT NULL DEFAULT 0,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`), UNIQUE INDEX `wa_campaign_recipient_unique` (`campaignId`, `threadKey`), INDEX `wa_campaign_recipient_ready` (`campaignId`, `status`, `id`), INDEX `wa_campaign_recipient_thread` (`threadKey`, `status`, `sentAt`),
  CONSTRAINT `WhatsAppCampaignRecipient_campaignId_fkey` FOREIGN KEY (`campaignId`) REFERENCES `WhatsAppCampaign` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `CampaignOrderAttribution` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `campaignRecipientId` BIGINT NOT NULL,
  `orderId` BIGINT NOT NULL,
  `revenue` INTEGER NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`), UNIQUE INDEX `CampaignOrderAttribution_orderId_key` (`orderId`), INDEX `campaign_order_recipient` (`campaignRecipientId`, `createdAt`),
  CONSTRAINT `CampaignOrderAttribution_campaignRecipientId_fkey` FOREIGN KEY (`campaignRecipientId`) REFERENCES `WhatsAppCampaignRecipient` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `CampaignOrderAttribution_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `CustomerOrder` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `WhatsAppCampaignThrottle` (
  `id` VARCHAR(32) NOT NULL DEFAULT 'primary',
  `nextSendAt` DATETIME(3) NULL,
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
