import { useQuery } from "@tanstack/react-query";
import { authenticatedApiRequest } from "@/lib/auth";

interface ItemMetadata {
  id: string;
  name: string;
  unit: "BOX" | "CRATE" | "KGS";
  quality?: string;
  vendorId?: string;
}

/**
 * Shared hook for accessing item metadata (id, name, unit) across the application.
 * This provides a lightweight cache for item lookups needed for calculations and display.
 * AsyncItemSelect and form components can both use this to avoid redundant queries.
 */
export function useItemMetadata(enabled: boolean = true) {
  const query = useQuery({
    queryKey: ["/api/items/metadata"],
    queryFn: async () => {
      const response = await authenticatedApiRequest(
        "GET",
        "/api/items?limit=100" // Fetch all items for metadata
      );
      const result = await response.json();
      return (result.data || []) as ItemMetadata[];
    },
    enabled,
    staleTime: 5 * 60 * 1000, // 5 minutes
    gcTime: 10 * 60 * 1000, // 10 minutes (formerly cacheTime)
  });

  const getItemUnit = (itemId: string): "BOX" | "CRATE" | "KGS" | null => {
    const items = query.data || [];
    const item = items.find((i) => i.id === itemId);
    return item?.unit || null;
  };

  const getItemName = (itemId: string): string => {
    const items = query.data || [];
    const item = items.find((i) => i.id === itemId);
    return item?.name || "Unknown Item";
  };

  const getItem = (itemId: string): ItemMetadata | undefined => {
    const items = query.data || [];
    return items.find((i) => i.id === itemId);
  };

  return {
    items: query.data || [],
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    getItemUnit,
    getItemName,
    getItem,
  };
}
