import { useQuery } from "@tanstack/react-query";
import { authenticatedApiRequest } from "@/lib/auth";

interface VendorMetadata {
  id: string;
  name: string;
  balance?: number;
}

/**
 * Shared hook for accessing vendor metadata (id, name) across the application.
 * This provides a lightweight cache for vendor lookups needed for display and business logic.
 * AsyncVendorSelect and form components can both use this to avoid redundant queries.
 */
export function useVendorMetadata(enabled: boolean = true) {
  const query = useQuery({
    queryKey: ["/api/vendors/metadata"],
    queryFn: async () => {
      const response = await authenticatedApiRequest(
        "GET",
        "/api/vendors?limit=100" // Fetch all vendors for metadata
      );
      const result = await response.json();
      return (result.data || []) as VendorMetadata[];
    },
    enabled,
    staleTime: 5 * 60 * 1000, // 5 minutes
    gcTime: 10 * 60 * 1000, // 10 minutes (formerly cacheTime)
  });

  const getVendorName = (vendorId: string): string => {
    const vendors = query.data || [];
    const vendor = vendors.find((v) => v.id === vendorId);
    return vendor?.name || "Unknown Vendor";
  };

  const getVendor = (vendorId: string): VendorMetadata | undefined => {
    const vendors = query.data || [];
    return vendors.find((v) => v.id === vendorId);
  };

  return {
    vendors: query.data || [],
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    getVendorName,
    getVendor,
  };
}
