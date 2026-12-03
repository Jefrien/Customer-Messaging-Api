ALTER TABLE `AgentConfiguration`
  ADD COLUMN `customTools` JSON NULL;

ALTER TABLE `AgentConfigurationRevision`
  ADD COLUMN `customTools` JSON NULL;

UPDATE `AgentConfiguration`
SET `customTools` = JSON_ARRAY()
WHERE `customTools` IS NULL;

UPDATE `AgentConfigurationRevision`
SET `customTools` = JSON_ARRAY()
WHERE `customTools` IS NULL;
