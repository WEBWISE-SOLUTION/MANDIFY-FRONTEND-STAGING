import { useCallback, useMemo, useRef } from 'react';
import { WindowedMenuList } from 'react-windowed-select';
import AsyncSelect from 'react-select/async';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { authenticatedApiRequest } from '@/lib/auth';
import { Retailer } from '../../../shared/schema';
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

interface RetailerOption {
  value: string;
  label: string;
}

interface AsyncRetailerSelectProps {
  value: string;
  onChange: (retailerId: string, retailerName?: string) => void;
  placeholder?: string;
  isDisabled?: boolean;
  className?: string;
  error?: boolean;
}

export function AsyncRetailerSelect({
  value,
  onChange,
  placeholder = "Select retailer...",
  isDisabled = false,
  className = "",
  error = false,
}: AsyncRetailerSelectProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Fetch retailers with search using React Query for caching
  const fetchRetailers = useCallback(async (searchTerm: string): Promise<RetailerOption[]> => {
    const data = await queryClient.fetchQuery({
      queryKey: ['/api/retailers', searchTerm],
      queryFn: async () => {
        try {
          const response = await authenticatedApiRequest(
            "GET",
            `/api/retailers?search=${encodeURIComponent(searchTerm)}&limit=20&status=active`
          );
          const result = await response.json() as { data: Retailer[]; pagination: any };
          return result.data || [];
        } catch (error) {
          toast({
            title: "Error",
            description: "Failed to load retailers. Please try again.",
            variant: "destructive",
          });
          return [];
        }
      },
      staleTime: 5 * 60 * 1000, // Cache for 5 minutes
    });

    return (data || []).map((retailer) => ({
      value: retailer.id,
      label: retailer.name,
    }));
  }, [queryClient, toast]);

  // Debounced load options function (300ms delay)
  const debouncedLoadOptions = useRef(
    debounce((inputValue: string, callback: (options: RetailerOption[]) => void) => {
      fetchRetailers(inputValue).then(callback);
    }, 300)
  ).current;

  // Fetch the selected retailer to display its label
  const { data: selectedRetailer } = useQuery({
    queryKey: ['/api/retailers', value],
    queryFn: async () => {
      if (!value) return null;
      try {
        const response = await authenticatedApiRequest("GET", `/api/retailers/${value}`);
        const data = await response.json() as Retailer;
        return data;
      } catch {
        return null;
      }
    },
    enabled: !!value,
  });

  // Create the selected option object
  const selectedOption = useMemo(() => {
    if (!value || !selectedRetailer) return null;
    return {
      value: selectedRetailer.id,
      label: selectedRetailer.name,
    };
  }, [value, selectedRetailer]);

  return (
    <AsyncSelect<RetailerOption, false>
      cacheOptions
      defaultOptions
      value={selectedOption}
      loadOptions={debouncedLoadOptions}
      onChange={(option) => onChange(option?.value || '', option?.label)}
      placeholder={placeholder}
      isDisabled={isDisabled}
      isClearable
      className={className}
      styles={getAsyncSelectStyles<RetailerOption>(error)}
      classNames={getAsyncSelectClassNames<RetailerOption>()}
      theme={getAsyncSelectTheme}
      components={{ MenuList: WindowedMenuList }}
      noOptionsMessage={({ inputValue }) => 
        inputValue ? `No retailers found for "${inputValue}"` : "Type to search retailers"
      }
      loadingMessage={() => "Loading retailers..."}
    />
  );
}
