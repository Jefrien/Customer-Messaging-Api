ALTER TABLE `AgentConfiguration`
  ADD COLUMN `operationalRules` LONGTEXT NULL;

ALTER TABLE `AgentConfigurationRevision`
  ADD COLUMN `operationalRules` LONGTEXT NULL;

UPDATE `AgentConfiguration`
SET `operationalRules` = CONCAT(
  'Urgencias y preparación: pasteles normales requieren al menos 4 horas. Para solicitudes dentro de ese plazo, consulta al personal si hay uno listo; no rechaces ni prometas disponibilidad. Fresas con crema de 7, 12 o 16 oz, frappés y malteadas pueden prepararse al momento.',
  CHAR(10), CHAR(10),
  'Fotos de pasteles: la fotografía comestible se puede agregar a cualquier tamaño del catálogo por Q30 y requiere al menos 2 días. Confirma que sí se puede y pide al cliente que envíe la imagen cuando quiera. Si necesita el pastel antes, ofrece consultar si se puede usar una foto no comestible; no inventes el plazo ni el precio y transfiere al personal para confirmarlos.',
  CHAR(10), CHAR(10),
  'Pedidos: para pasteles cuadrados de 35–45 y 50–100 porciones, confirma con el personal el recargo del pan de chocolate antes de cotizarlo. Transfiere cuando el precio, disponibilidad, entrega o política no estén confirmados. El takeover humano pausa las respuestas automáticas.'
)
WHERE `operationalRules` IS NULL;

UPDATE `AgentConfigurationRevision`
SET `operationalRules` = CONCAT(
  'Urgencias y preparación: pasteles normales requieren al menos 4 horas. Para solicitudes dentro de ese plazo, consulta al personal si hay uno listo; no rechaces ni prometas disponibilidad. Fresas con crema de 7, 12 o 16 oz, frappés y malteadas pueden prepararse al momento.',
  CHAR(10), CHAR(10),
  'Fotos de pasteles: la fotografía comestible se puede agregar a cualquier tamaño del catálogo por Q30 y requiere al menos 2 días. Confirma que sí se puede y pide al cliente que envíe la imagen cuando quiera. Si necesita el pastel antes, ofrece consultar si se puede usar una foto no comestible; no inventes el plazo ni el precio y transfiere al personal para confirmarlos.',
  CHAR(10), CHAR(10),
  'Pedidos: para pasteles cuadrados de 35–45 y 50–100 porciones, confirma con el personal el recargo del pan de chocolate antes de cotizarlo. Transfiere cuando el precio, disponibilidad, entrega o política no estén confirmados. El takeover humano pausa las respuestas automáticas.'
)
WHERE `operationalRules` IS NULL;

ALTER TABLE `AgentConfiguration`
  MODIFY COLUMN `operationalRules` LONGTEXT NOT NULL;

ALTER TABLE `AgentConfigurationRevision`
  MODIFY COLUMN `operationalRules` LONGTEXT NOT NULL;
