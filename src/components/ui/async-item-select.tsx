import { useCallback, useMemo, useRef } from 'react';
import { WindowedMenuList } from 'react-windowed-select';
import AsyncSelect from 'react-select/async';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { authenticatedApiRequest } from '@/lib/auth';
import { Item, ItemWithVendor } from '../../../shared/schema';
import { getAsyncSelectStyles, getAsyncSelectClassNames, getAsyncSelectTheme } from './async-select-styles';
import { useToast } from '@/hooks/use-toast';
import { OptionProps, SingleValueProps, components } from 'react-select';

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

interface ItemOption {
  value: string;
  label: string;
  item: ItemWithVendor;
}

interface AsyncItemSelectProps {
  value: string;
  onChange: (itemId: string) => void;
  placeholder?: string;
  isDisabled?: boolean;
  className?: string;
  error?: boolean;
  vendorId?: string;
}

// Custom option component with enhanced display
const CustomOption = (props: OptionProps<ItemOption, false>) => {
  const { data } = props;
  return (
    <components.Option {...props}>
      <div className="flex flex-col">
        <div className="font-medium">
          {data.item.name} - {data.item.quality}
        </div>
        <div className="text-xs text-muted-foreground">
          Unit: {data.item.unit}
          {data.item.vendor && ` | Vendor: ${data.item.vendor.name}`}
        </div>
      </div>
    </components.Option>
  );
};

// Custom single value component with enhanced display
const CustomSingleValue = (props: SingleValueProps<ItemOption, false>) => {
  const { data } = props;
  const vendorName = data.item.vendor?.name || '';
  return (
    <components.SingleValue {...props}>
      <div className="flex items-center">
        <span className="text-sm">
          {data.item.name} - {data.item.quality}{vendorName ? ` - ${vendorName}` : ''}
        </span>
      </div>
    </components.SingleValue>
  );
};

export function AsyncItemSelect({
  value,
  onChange,
  placeholder = "Select item...",
  isDisabled = false,
  className = "",
  error = false,
  vendorId,
}: AsyncItemSelectProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Fetch items with search using React Query for caching
  const fetchItems = useCallback(async (searchTerm: string): Promise<ItemOption[]> => {
    const data = await queryClient.fetchQuery({
      queryKey: ['/api/items', searchTerm, vendorId],
      queryFn: async () => {
        try {
          const vendorParam = vendorId ? `&vendorId=${vendorId}` : '';
          const response = await authenticatedApiRequest(
            "GET",
            `/api/items?search=${encodeURIComponent(searchTerm)}&limit=20&isActive=true${vendorParam}`
          );
          const result = await response.json() as { data: ItemWithVendor[]; pagination: any };
          return result.data || [];
        } catch (error) {
          toast({
            title: "Error",
            description: "Failed to load items. Please try again.",
            variant: "destructive",
          });
          return [];
        }
      },
      staleTime: 5 * 60 * 1000, // Cache for 5 minutes
    });

    return (data || []).map((item) => ({
      value: item.id,
      label: `${item.name} - ${item.quality}`,
      item: item,
    }));
  }, [queryClient, toast, vendorId]);

  // Debounced load options function (300ms delay)
  const debouncedLoadOptions = useRef(
    debounce((inputValue: string, callback: (options: ItemOption[]) => void) => {
      fetchItems(inputValue).then(callback);
    }, 300)
  ).current;

  // Fetch the selected item to display its label
  const { data: selectedItem } = useQuery({
    queryKey: ['/api/items', value, 'with-vendor'],
    queryFn: async () => {
      if (!value) return null;
      try {
        // First try to get from cache (search results)
        const cachedItems = queryClient.getQueriesData<ItemWithVendor[]>({
          queryKey: ['/api/items'],
          exact: false,
        });
        
        // Look for the item in any cached search results
        for (const [, data] of cachedItems) {
          if (Array.isArray(data)) {
            const found = data.find((item) => item.id === value);
            if (found) return found;
          }
        }
        
        // If not in cache, fetch it (this should include vendor data from backend)
        const response = await authenticatedApiRequest("GET", `/api/items/${value}`);
        const data = await response.json() as ItemWithVendor;
        return data;
      } catch {
        return null;
      }
    },
    enabled: !!value,
  });

  // Create the selected option object
  const selectedOption = useMemo(() => {
    if (!value || !selectedItem) return null;
    return {
      value: selectedItem.id,
      label: `${selectedItem.name} - ${selectedItem.quality}`,
      item: selectedItem,
    };
  }, [value, selectedItem]);

  return (
    <AsyncSelect<ItemOption, false>
      cacheOptions
      defaultOptions
      value={selectedOption}
      loadOptions={debouncedLoadOptions}
      onChange={(option) => onChange(option?.value || '')}
      placeholder={placeholder}
      isDisabled={isDisabled}
      isClearable
      className={className}
      styles={getAsyncSelectStyles<ItemOption>(error)}
      classNames={getAsyncSelectClassNames<ItemOption>()}
      theme={getAsyncSelectTheme}
      components={{
        MenuList: WindowedMenuList,
        Option: CustomOption,
        SingleValue: CustomSingleValue,
      }}
      getOptionValue={(option) => option.value}
      getOptionLabel={(option) => option.label}
      noOptionsMessage={({ inputValue }) => 
        inputValue ? `No items found for "${inputValue}"` : "Type to search items"
      }
      loadingMessage={() => "Loading items..."}
    />
  );
}
