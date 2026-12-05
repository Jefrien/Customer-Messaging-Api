import type { AgentConfiguration, AgentConfigurationInput } from "./api";

export function changedConfigurationLabels(
  current: AgentConfiguration,
  proposed: AgentConfigurationInput,
) {
  const labels: Array<[boolean, string]> = [
    [current.model !== proposed.model, "Modelo"],
    [current.instructions !== proposed.instructions, "Instrucciones"],
    [
      current.operationalRules !== proposed.operationalRules,
      "Reglas operativas",
    ],
    [current.knowledge !== proposed.knowledge, "Conocimiento"],
    [current.menuImageUrl !== proposed.menuImageUrl, "Imagen"],
    [
      JSON.stringify(current.menuItems) !== JSON.stringify(proposed.menuItems),
      "Productos",
    ],
    [
      JSON.stringify(current.menuCategories) !==
        JSON.stringify(proposed.menuCategories),
      "Categorías",
    ],
    [
      JSON.stringify(current.tools) !== JSON.stringify(proposed.tools),
      "Herramientas",
    ],
    [
      JSON.stringify(current.customTools) !==
        JSON.stringify(proposed.customTools),
      "Herramientas personalizadas",
    ],
  ];
  return labels.filter(([changed]) => changed).map(([, label]) => label);
}

export function configurationProposalChanges(
  current: AgentConfiguration,
  proposed: AgentConfigurationInput,
) {
  const changes: Array<{ label: string; before: string; after: string }> = [];
  if (current.model !== proposed.model)
    changes.push({
      label: "Modelo",
      before: current.model,
      after: proposed.model,
    });
  if (current.instructions !== proposed.instructions)
    changes.push({
      label: "Instrucciones adicionales",
      before: current.instructions || "(vacías)",
      after: proposed.instructions || "(vacías)",
    });
  if (current.operationalRules !== proposed.operationalRules)
    changes.push({
      label: "Reglas operativas",
      before: current.operationalRules || "(vacías)",
      after: proposed.operationalRules || "(vacías)",
    });
  if (current.knowledge !== proposed.knowledge)
    changes.push({
      label: "Conocimiento del negocio",
      before: current.knowledge,
      after: proposed.knowledge,
    });
  if (current.menuImageUrl !== proposed.menuImageUrl)
    changes.push({
      label: "Imagen del menú",
      before: current.menuImageUrl || "(sin imagen)",
      after: proposed.menuImageUrl || "(sin imagen)",
    });
  if (
    JSON.stringify(current.menuCategories) !==
    JSON.stringify(proposed.menuCategories)
  )
    changes.push({
      label: "Categorías",
      before: current.menuCategories.join(" · "),
      after: proposed.menuCategories.join(" · "),
    });
  const oldProducts = new Map(
    current.menuItems.map((product) => [product.code, product]),
  );
  const newProducts = new Map(
    proposed.menuItems.map((product) => [product.code, product]),
  );
  for (const product of proposed.menuItems) {
    const old = oldProducts.get(product.code);
    if (!old)
      changes.push({
        label: `Producto agregado · ${product.name}`,
        before: "No existía",
        after: `${product.category} · Q${product.price} · ${product.enabled ? "Disponible" : "Desactivado"}`,
      });
    else if (JSON.stringify(old) !== JSON.stringify(product))
      changes.push({
        label: `Producto editado · ${product.name}`,
        before: `${old.category} · Q${old.price} · ${old.enabled ? "Disponible" : "Desactivado"}`,
        after: `${product.category} · Q${product.price} · ${product.enabled ? "Disponible" : "Desactivado"}`,
      });
  }
  for (const product of current.menuItems)
    if (!newProducts.has(product.code))
      changes.push({
        label: `Producto eliminado · ${product.name}`,
        before: `${product.category} · Q${product.price}`,
        after: "Se eliminará",
      });
  if (JSON.stringify(current.tools) !== JSON.stringify(proposed.tools))
    changes.push({
      label: "Herramientas",
      before: JSON.stringify(current.tools),
      after: JSON.stringify(proposed.tools),
    });
  if (
    JSON.stringify(current.customTools) !== JSON.stringify(proposed.customTools)
  )
    changes.push({
      label: "Herramientas personalizadas",
      before: JSON.stringify(current.customTools, null, 2),
      after: JSON.stringify(proposed.customTools, null, 2),
    });
  return changes;
}
