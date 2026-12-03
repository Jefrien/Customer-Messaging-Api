ALTER TABLE `AgentConfiguration`
  ADD COLUMN `menuItems` JSON NULL;

ALTER TABLE `AgentConfigurationRevision`
  ADD COLUMN `menuItems` JSON NULL;
