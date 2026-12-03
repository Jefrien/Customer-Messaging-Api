CREATE TABLE `AgentConfiguration` (
  `id` VARCHAR(32) NOT NULL DEFAULT 'primary',
  `version` INTEGER NOT NULL DEFAULT 1,
  `model` VARCHAR(100) NOT NULL,
  `instructions` TEXT NOT NULL,
  `knowledge` LONGTEXT NOT NULL,
  `menuImageUrl` VARCHAR(2048) NULL,
  `tools` JSON NOT NULL,
  `updatedBy` VARCHAR(254) NULL,
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `AgentConfigurationRevision` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `configId` VARCHAR(32) NOT NULL,
  `version` INTEGER NOT NULL,
  `model` VARCHAR(100) NOT NULL,
  `instructions` TEXT NOT NULL,
  `knowledge` LONGTEXT NOT NULL,
  `menuImageUrl` VARCHAR(2048) NULL,
  `tools` JSON NOT NULL,
  `updatedBy` VARCHAR(254) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `agent_config_revision_version`(`configId`, `version`),
  INDEX `agent_config_revision_date`(`configId`, `createdAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `AgentConfigurationRevision_configId_fkey` FOREIGN KEY (`configId`) REFERENCES `AgentConfiguration`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
