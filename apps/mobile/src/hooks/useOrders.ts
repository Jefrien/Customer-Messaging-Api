import { useCallback, useEffect, useState } from "react";
import { api, type CustomerOrder } from "../lib/api";
import type { OrderView } from "../pages/OrdersPage";

interface UseOrdersOptions {
  enabled: boolean;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
  onPipelineChanged: () => Promise<void>;
}

export function useOrders({
  enabled,
  onError,
  onNotice,
  onPipelineChanged,
}: UseOrdersOptions) {
  const [view, setView] = useState<OrderView>("pending");
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const [registeringId, setRegisteringId] = useState<string | null>(null);

  const load = useCallback(
    async (nextView = view) => {
      setLoading(true);
      try {
        setOrders((await api.orders(nextView)).items);
      } catch (reason) {
        onError(
          reason instanceof Error
            ? reason.message
            : "No se pudieron cargar los pedidos",
        );
      } finally {
        setLoading(false);
      }
    },
    [view, onError],
  );

  useEffect(() => {
    if (enabled) void load();
  }, [enabled, load]);

  const register = useCallback(
    async (order: CustomerOrder) => {
      setRegisteringId(order.id);
      try {
        await api.registerOrder(order.id);
        onNotice("Pedido movido a Registrados");
        await Promise.all([load(view), onPipelineChanged()]);
      } catch (reason) {
        onError(
          reason instanceof Error
            ? reason.message
            : "No se pudo actualizar el pedido",
        );
      } finally {
        setRegisteringId(null);
      }
    },
    [load, onError, onNotice, onPipelineChanged, view],
  );

  return { view, setView, orders, loading, registeringId, load, register };
}
