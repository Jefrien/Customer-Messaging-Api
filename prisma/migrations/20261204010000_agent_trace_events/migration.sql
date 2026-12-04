CREATE TABLE `AgentTraceEvent` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `threadKey` CHAR(64) NOT NULL,
    `jobId` BIGINT NULL,
    `event` VARCHAR(64) NOT NULL,
    `level` VARCHAR(16) NOT NULL,
    `summary` VARCHAR(512) NOT NULL,
    `details` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `agent_trace_thread` (`threadKey`, `id`),
    INDEX `agent_trace_job` (`jobId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
