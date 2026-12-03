ALTER TABLE `CustomerOrder`
  ADD COLUMN `registeredAt` DATETIME(3) NULL,
  ADD INDEX `customer_order_registered`(`registeredAt`, `createdAt`);

CREATE TABLE `ConversationReadState` (
  `threadKey` CHAR(64) NOT NULL,
  `readThroughRowId` BIGINT NOT NULL DEFAULT 0,
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`threadKey`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `StaffPushDevice` (
  `id` CHAR(36) NOT NULL,
  `userId` CHAR(36) NOT NULL,
  `tokenHash` CHAR(64) NOT NULL,
  `token` TEXT NOT NULL,
  `platform` ENUM('ANDROID', 'IOS') NOT NULL,
  `lastSeenAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `StaffPushDevice_tokenHash_key`(`tokenHash`),
  INDEX `staff_push_user_seen`(`userId`, `lastSeenAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `StaffPushDevice_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `StaffUser`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `PushNotificationJob` (
  `messageRowId` BIGINT NOT NULL,
  `availableAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `attempts` INTEGER NOT NULL DEFAULT 0,
  `leaseToken` CHAR(36) NULL,
  `finishedAt` DATETIME(3) NULL,
  `failedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `push_job_ready`(`finishedAt`, `failedAt`, `availableAt`, `messageRowId`),
  PRIMARY KEY (`messageRowId`),
  CONSTRAINT `PushNotificationJob_messageRowId_fkey` FOREIGN KEY (`messageRowId`) REFERENCES `WhatsAppMessage`(`rowId`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
