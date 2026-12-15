import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "../contexts/AppContext";
import { ApiError } from "../infrastructure/api-gateway";
export function useCatalog() {
  const { gateway, user } = useApp();
  return useQuery({
    queryKey: ["catalog", user?.id],
    queryFn: () => gateway.catalog(),
    enabled: !!user,
    refetchInterval: 30000,
  });
}
export function useAppointments() {
  const { gateway, user } = useApp();
  return useQuery({
    queryKey: ["appointments", user?.id],
    queryFn: () => gateway.appointments(),
    enabled: !!user,
    refetchInterval: 30000,
  });
}
export function useNotifications() {
  const { gateway, user } = useApp();
  return useQuery({
    queryKey: ["notifications", user?.id],
    queryFn: () => gateway.notifications(),
    enabled: !!user && user.role !== "master",
    refetchInterval: 30000,
  });
}
export function useAction<T, R>(
  action: (value: T) => Promise<R>,
  onSuccess?: (value: R) => void,
) {
  const client = useQueryClient();
  const { notice } = useApp();
  return useMutation({
    mutationFn: action,
    onSuccess: (result) => {
      void client.invalidateQueries();
      onSuccess?.(result);
    },
    onError: (error) => {
      notice(error.message);
      if (error instanceof ApiError && error.status === 409) void client.invalidateQueries();
    },
  });
}
