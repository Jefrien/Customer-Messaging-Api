CREATE TABLE `CustomerSegmentMember` (
  `segmentId` CHAR(36) NOT NULL,
  `threadKey` CHAR(64) NOT NULL,
  `addedBy` VARCHAR(254) NOT NULL,
  `addedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`segmentId`, `threadKey`),
  INDEX `customer_segment_member_contact` (`threadKey`),
  CONSTRAINT `CustomerSegmentMember_segmentId_fkey` FOREIGN KEY (`segmentId`) REFERENCES `CustomerSegment` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `CustomerSegmentMember_threadKey_fkey` FOREIGN KEY (`threadKey`) REFERENCES `WhatsAppContact` (`threadKey`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
