import { useQuery } from "@tanstack/react-query";
import { authenticatedApiRequest } from "@/lib/auth";

interface RetailerMetadata {
  id: string;
  name: string;
  balance?: number;
  onAccountCredit?: number;
}

/**
 * Shared hook for accessing retailer metadata (id, name) across the application.
 * This provides a lightweight cache for retailer lookups needed for display and business logic.
 * AsyncRetailerSelect and form components can both use this to avoid redundant queries.
 */
export function useRetailerMetadata(enabled: boolean = true) {
  const query = useQuery({
    queryKey: ["/api/retailers/metadata"],
    queryFn: async () => {
      const response = await authenticatedApiRequest(
        "GET",
        "/api/retailers?limit=100" // Fetch all retailers for metadata
      );
      const result = await response.json();
      return (result.data || []) as RetailerMetadata[];
    },
    enabled,
    staleTime: 5 * 60 * 1000, // 5 minutes
    gcTime: 10 * 60 * 1000, // 10 minutes (formerly cacheTime)
  });

  const getRetailerName = (retailerId: string): string => {
    const retailers = query.data || [];
    const retailer = retailers.find((r) => r.id === retailerId);
    return retailer?.name || "Unknown Retailer";
  };

  const getRetailer = (retailerId: string): RetailerMetadata | undefined => {
    const retailers = query.data || [];
    return retailers.find((r) => r.id === retailerId);
  };

  return {
    retailers: query.data || [],
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    getRetailerName,
    getRetailer,
  };
}
