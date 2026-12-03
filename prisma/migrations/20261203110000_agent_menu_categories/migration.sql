ALTER TABLE `AgentConfiguration`
  ADD COLUMN `menuCategories` JSON NULL;

ALTER TABLE `AgentConfigurationRevision`
  ADD COLUMN `menuCategories` JSON NULL;
