CREATE TABLE `CustomerOrder` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `reference` VARCHAR(24) NOT NULL,
    `sourceWamid` VARCHAR(512) NOT NULL,
    `accountId` VARCHAR(64) NOT NULL,
    `phoneNumberId` VARCHAR(64) NOT NULL,
    `threadKey` CHAR(64) NOT NULL,
    `peerPhone` VARCHAR(32) NULL,
    `peerUserId` VARCHAR(128) NULL,
    `customerName` VARCHAR(160) NOT NULL,
    `status` ENUM('PLACED', 'PENDING_PAYMENT', 'NEEDS_HUMAN', 'CANCELLED') NOT NULL,
    `paymentStatus` ENUM('NOT_REQUIRED', 'OPTIONAL', 'PENDING', 'VERIFIED') NOT NULL,
    `requestedAt` DATETIME(3) NOT NULL,
    `fulfillment` VARCHAR(16) NOT NULL,
    `deliveryAddress` TEXT NULL,
    `subtotal` INT NOT NULL,
    `total` INT NOT NULL,
    `customerNotes` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `CustomerOrder_reference_key`(`reference`),
    UNIQUE INDEX `CustomerOrder_sourceWamid_key`(`sourceWamid`),
    INDEX `customer_order_thread`(`threadKey`, `createdAt`),
    INDEX `customer_order_status_date`(`status`, `requestedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `CustomerOrderItem` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `orderId` BIGINT NOT NULL,
    `productCode` VARCHAR(64) NOT NULL,
    `name` VARCHAR(160) NOT NULL,
    `quantity` INT NOT NULL,
    `unitPrice` INT NOT NULL,
    `lineTotal` INT NOT NULL,
    `options` JSON NOT NULL,
    INDEX `customer_order_item_order`(`orderId`),
    PRIMARY KEY (`id`),
    CONSTRAINT `CustomerOrderItem_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `CustomerOrder`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `AgentHandoffRequest` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `sourceWamid` VARCHAR(512) NOT NULL,
    `threadKey` CHAR(64) NOT NULL,
    `accountId` VARCHAR(64) NOT NULL,
    `phoneNumberId` VARCHAR(64) NOT NULL,
    `peerPhone` VARCHAR(32) NULL,
    `peerUserId` VARCHAR(128) NULL,
    `reason` ENUM('URGENT_ORDER', 'UNSUPPORTED_PRODUCT', 'OPERATOR_REQUESTED', 'BUSINESS_REVIEW') NOT NULL,
    `details` JSON NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `resolvedAt` DATETIME(3) NULL,
    UNIQUE INDEX `AgentHandoffRequest_sourceWamid_key`(`sourceWamid`),
    INDEX `agent_handoff_thread`(`threadKey`, `resolvedAt`, `createdAt`),
    PRIMARY KEY (`id`),
    CONSTRAINT `AgentHandoffRequest_threadKey_fkey` FOREIGN KEY (`threadKey`) REFERENCES `AgentThread`(`threadKey`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
