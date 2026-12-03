CREATE TABLE `AgentRuntimeSettings` (
  `id` VARCHAR(32) NOT NULL DEFAULT 'primary',
  `testModeEnabled` BOOLEAN NOT NULL DEFAULT false,
  `testPhoneNumber` VARCHAR(15) NULL,
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
