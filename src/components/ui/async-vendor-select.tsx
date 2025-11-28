import { useCallback, useMemo, useRef } from 'react';
import { WindowedMenuList } from 'react-windowed-select';
import AsyncSelect from 'react-select/async';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { authenticatedApiRequest } from '@/lib/auth';
import { Vendor } from '../../../shared/schema';
import { getAsyncSelectStyles, getAsyncSelectClassNames, getAsyncSelectTheme } from './async-select-styles';
import { useToast } from '@/hooks/use-toast';

// Debounce helper function
function debounce<T extends (...args: any[]) => any>(
  func: T,
  delay: number
): (...args: Parameters<T>) => void {
  let timeoutId: ReturnType<typeof setTimeout>;
  return (...args: Parameters<T>) => {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => func(...args), delay);
  };
}

interface VendorOption {
  value: string;
  label: string;
}

interface AsyncVendorSelectProps {
  value: string;
  onChange: (vendorId: string, vendorName?: string) => void;
  placeholder?: string;
  isDisabled?: boolean;
  className?: string;
  error?: boolean;
}

export function AsyncVendorSelect({
  value,
  onChange,
  placeholder = "Select vendor...",
  isDisabled = false,
  className = "",
  error = false,
}: AsyncVendorSelectProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Fetch vendors with search using React Query for caching
  const fetchVendors = useCallback(async (searchTerm: string): Promise<VendorOption[]> => {
    const data = await queryClient.fetchQuery({
      queryKey: ['/api/vendors', searchTerm],
      queryFn: async () => {
        try {
          const response = await authenticatedApiRequest(
            "GET",
            `/api/vendors?search=${encodeURIComponent(searchTerm)}&limit=20&status=active`
          );
          const result = await response.json() as { data: Vendor[]; pagination: any };
          return result.data || [];
        } catch (error) {
          toast({
            title: "Error",
            description: "Failed to load vendors. Please try again.",
            variant: "destructive",
          });
          return [];
        }
      },
      staleTime: 5 * 60 * 1000, // Cache for 5 minutes
    });

    return (data || []).map((vendor) => ({
      value: vendor.id,
      label: vendor.name,
    }));
  }, [queryClient, toast]);

  // Debounced load options function (300ms delay)
  const debouncedLoadOptions = useRef(
    debounce((inputValue: string, callback: (options: VendorOption[]) => void) => {
      fetchVendors(inputValue).then(callback);
    }, 300)
  ).current;

  // Fetch the selected vendor to display its label
  const { data: selectedVendor } = useQuery({
    queryKey: ['/api/vendors', value],
    queryFn: async () => {
      if (!value) return null;
      try {
        const response = await authenticatedApiRequest("GET", `/api/vendors/${value}`);
        const data = await response.json() as Vendor;
        return data;
      } catch {
        return null;
      }
    },
    enabled: !!value,
  });

  // Create the selected option object
  const selectedOption = useMemo(() => {
    if (!value || !selectedVendor) return null;
    return {
      value: selectedVendor.id,
      label: selectedVendor.name,
    };
  }, [value, selectedVendor]);

  return (
    <AsyncSelect<VendorOption, false>
      cacheOptions
      defaultOptions
      value={selectedOption}
      loadOptions={debouncedLoadOptions}
      onChange={(option) => onChange(option?.value || '', option?.label)}
      placeholder={placeholder}
      isDisabled={isDisabled}
      isClearable
      className={className}
      styles={getAsyncSelectStyles<VendorOption>(error)}
      classNames={getAsyncSelectClassNames<VendorOption>()}
      theme={getAsyncSelectTheme}
      components={{ MenuList: WindowedMenuList }}
      noOptionsMessage={({ inputValue }) => 
        inputValue ? `No vendors found for "${inputValue}"` : "Type to search vendors"
      }
      loadingMessage={() => "Loading vendors..."}
    />
  );
}
