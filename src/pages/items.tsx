import { useState } from "react";
import { useQuery, useMutation, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import AppLayout from "@/components/layout/app-layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/data-table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Search, Plus, Edit, Package, Trash2 } from "lucide-react";
import ItemForm from "@/components/forms/item-form";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { useToast } from "@/hooks/use-toast";
import { authenticatedApiRequest, authService } from "@/lib/auth";
import { PaginationOptions, PaginatedResult, ItemWithVendor } from "../../../shared/schema";
import { logEventHandlerError, logMutationError } from "@/lib/error-logger";
import { SkeletonCard, SkeletonTable } from "@/components/ui/skeleton-loaders";
import { Skeleton } from "@/components/ui/skeleton";

type StatusFilter = "all" | "true" | "false";

export default function Items() {
  const [paginationOptions, setPaginationOptions] = useState<PaginationOptions>({
    page: 1,
    limit: 10,
    search: "",
    sortBy: "name",
    sortOrder: "asc"
  });
  const [searchInput, setSearchInput] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const [showForm, setShowForm] = useState(false);
  const [editingItem, setEditingItem] = useState<ItemWithVendor | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<{
    open: boolean;
    itemId: string;
    itemInfo: string;
  }>({
    open: false,
    itemId: "",
    itemInfo: "",
  });
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Get current user role
  const currentUser = authService.getCurrentUser();
  const isAdmin = currentUser?.role === "Admin";

  const { data: itemsResult, isLoading, isFetching, isError, error } = useQuery<PaginatedResult<ItemWithVendor>>({
    queryKey: ["/api/items", paginationOptions, statusFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (paginationOptions.page) params.append('page', paginationOptions.page.toString());
      if (paginationOptions.limit) params.append('limit', paginationOptions.limit.toString());
      if (paginationOptions.search) params.append('search', paginationOptions.search);
      if (paginationOptions.sortBy) params.append('sortBy', paginationOptions.sortBy);
      if (paginationOptions.sortOrder) params.append('sortOrder', paginationOptions.sortOrder);

      // Only add isActive filter if it's not "all"
      if (statusFilter !== "all") {
        params.append("isActive", statusFilter);
      }
      
      const response = await authenticatedApiRequest("GET", `/api/items?${params.toString()}`);
      return response.json();
    },
    placeholderData: keepPreviousData,
  });

  const handlePageChange = (page: number) => {
    setPaginationOptions(prev => ({ ...prev, page }));
  };
  
  const handlePageSizeChange = (limit: number) => {
    setPaginationOptions(prev => ({ ...prev, limit, page: 1 }));
  };
  
  const handleSearchChange = (search: string) => {
    setPaginationOptions(prev => ({ ...prev, search, page: 1 }));
  };

  const handleSearchInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setSearchInput(value);
    handleSearchChange(value);
  };

  const handleRefresh = async () => {
    await queryClient.refetchQueries({ queryKey: ["/api/items"] });
  };

  const deleteItemMutation = useMutation({
    mutationFn: async (itemId: string) => {
      // Use hard delete mode since we want permanent deletion
      await authenticatedApiRequest("DELETE", `/api/items/${itemId}?mode=hard`);
    },
    onSuccess: () => {
      toast({
        title: "Item deleted",
        description: "Item has been deleted successfully",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/items"] });
      setDeleteConfirm({ open: false, itemId: "", itemInfo: "" });
    },
    onError: (error) => {
      toast({
        title: "Error",
        description: error instanceof Error ? error.message : "Failed to delete item",
        variant: "destructive",
      });
    },
  });
  
  const handleSortChange = (sortBy: string, sortOrder: string) => {
    setPaginationOptions(prev => ({ ...prev, sortBy, sortOrder: sortOrder as 'asc' | 'desc' }));
  };
  
  const handleStatusFilterChange = (status: StatusFilter) => {
    setStatusFilter(status);
    setPaginationOptions(prev => ({ ...prev, page: 1 }));
  };


  const handleEdit = (item: ItemWithVendor) => {
    try {
      if (!item) {
        throw new Error('Invalid item data');
      }
      setEditingItem(item);
      setShowForm(true);
    } catch (error) {
      logEventHandlerError(error, 'handleEdit', { itemId: item?.id });
      toast({
        title: "Error",
        description: "Failed to open item for editing",
        variant: "destructive",
      });
    }
  };

  const handleCloseForm = () => {
    try {
      setShowForm(false);
      setEditingItem(null);
    } catch (error) {
      logEventHandlerError(error, 'handleCloseForm');
      toast({
        title: "Error",
        description: "Failed to close form",
        variant: "destructive",
      });
    }
  };

  const handleDeleteItem = (row: ItemWithVendor) => {
    try {
      const itemName = row.name || "Unknown Item";
      const quality = row.quality || "";
      const itemInfo = quality ? `${itemName} - ${quality}` : itemName;
      
      setDeleteConfirm({
        open: true,
        itemId: row.id,
        itemInfo,
      });
    } catch (error) {
      logEventHandlerError(error, 'handleDeleteItem', { itemId: row?.id });
      toast({
        title: "Error",
        description: "Failed to initiate item deletion",
        variant: "destructive",
      });
    }
  };

  const confirmDeleteItem = async () => {
    if (!deleteConfirm.itemId) return;

    try {
      await deleteItemMutation.mutateAsync(deleteConfirm.itemId);
      setDeleteConfirm({ open: false, itemId: "", itemInfo: "" });
    } catch (error) {
      // Error handling is managed by deleteItemMutation.onError
    }
  };

  const getVendorName = (item: ItemWithVendor) => {
    try {
      if (!item) {
        return "Unknown Item";
      }
      return item.vendor ? item.vendor.name : "Unknown Vendor";
    } catch (error) {
      logEventHandlerError(error, 'getVendorName', { itemId: item?.id });
      return "Error Loading Vendor";
    }
  };  // Define table columns
  const columns = [
    {
      accessorKey: "name",
      header: "Name",
      cell: (value: string) => <div className="font-medium">{value}</div>,
    },
    {
      accessorKey: "quality",
      header: "Quality",
      cell: (value: string) => value,
    },
    {
      accessorKey: "unit",
      header: "Unit",
      cell: (value: string) => (
        <Badge variant="outline">
          {value?.charAt(0).toUpperCase() + value?.slice(1) || "N/A"}
        </Badge>
      ),
    },
    {
      accessorKey: "vendorId",
      header: "Vendor",
      cell: (value: string, row: ItemWithVendor) => getVendorName(row),
    },
    {
      accessorKey: "isActive",
      header: "Status",
      cell: (value: boolean) => (
        <Badge variant={value ? "default" : "secondary"}>
          {value ? "Active" : "Inactive"}
        </Badge>
      ),
    },
    {
      accessorKey: "id",
      header: "Actions",
      cell: (value: string, row: ItemWithVendor) => (
        <div className="flex space-x-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => handleEdit(row)}
            data-testid={`button-edit-${value}`}
            title="Edit Item"
          >
            <Edit className="h-4 w-4" />
          </Button>
          {isAdmin && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => handleDeleteItem(row)}
              className="text-destructive hover:text-destructive hover:bg-destructive/10"
              title="Delete Item"
              data-testid={`button-delete-item-${value}`}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  if (isLoading) {
    return (
      <AppLayout>
        <div className="flex-1 p-3 sm:p-4 lg:p-5">
          <div className="space-y-4 sm:space-y-5">
            {/* Header skeleton */}
            <Skeleton className="h-8 w-64" />
            
            {/* Table skeleton */}
            <SkeletonTable rows={10} columns={6} showHeader={true} />
          </div>
        </div>
      </AppLayout>
    );
  }

  if (isError) {
    return (
      <AppLayout>
        <div className="flex-1 flex flex-col items-center justify-center p-3 sm:p-4 lg:p-5">
          <div className="text-center space-y-4">
            <h2 className="text-xl sm:text-2xl font-semibold text-red-600">Error Loading Items</h2>
            <p className="text-gray-600 max-w-md">
              {error instanceof Error ? error.message : "Failed to load items. Please try again."}
            </p>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition-colors"
            >
              Retry
            </button>
          </div>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>

      <div className="flex-1 flex flex-col">
        {/* Header */}
        <header className="bg-card border-b border-border px-4 py-2">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-xl sm:text-2xl font-semibold text-foreground">Items</h2>
              <p className="text-xs sm:text-sm text-muted-foreground">
                Manage item types, qualities, and details
              </p>
            </div>
            <Button onClick={() => setShowForm(true)} data-testid="button-add-item">
              <Plus className="mr-2 h-4 w-4" />
              Add Item
            </Button>
          </div>
        </header>

        {/* Content */}
        <main className="flex-1 overflow-auto p-3 sm:p-4">
          <Card>
            <CardHeader>
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <CardTitle>All Items</CardTitle>
                </div>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <div className="relative flex-1 max-w-sm">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Search items by name or quality..."
                      value={searchInput}
                      onChange={handleSearchInputChange}
                      className="pl-8"
                      data-testid="input-search-items"
                      data-search-input
                    />
                  </div>
                  <Select
                    value={statusFilter}
                    onValueChange={handleStatusFilterChange}
                  >
                    <SelectTrigger
                      className="w-full sm:w-48"
                      data-testid="select-status-filter"
                    >
                      <SelectValue placeholder="Filter by status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Items</SelectItem>
                      <SelectItem value="true">Active</SelectItem>
                      <SelectItem value="false">Inactive</SelectItem>
                    </SelectContent>
                  </Select>

                </div>
              </div>
            </CardHeader>
            <CardContent>
              <DataTable
                data={itemsResult?.data || []}
                columns={columns}
                paginationMetadata={itemsResult?.pagination}
                onPageChange={handlePageChange}
                onPageSizeChange={handlePageSizeChange}
                onSearchChange={handleSearchChange}
                onSortChange={handleSortChange}
                isLoading={isFetching}
                enableRowSelection={true}
                rowKey="id"
                emptyStateIcon={Package}
                emptyStateTitle="No items yet"
                searchTerm={searchInput}
                hasActiveFilters={statusFilter !== 'all'}
                onRefresh={handleRefresh}
              />
            </CardContent>
          </Card>
        </main>
      </div>

      <ItemForm
        open={showForm}
        onOpenChange={handleCloseForm}
        item={editingItem}
      />

      <ConfirmationDialog
        open={deleteConfirm.open}
        onOpenChange={(open) => !open && setDeleteConfirm({ open: false, itemId: "", itemInfo: "" })}
        title="Delete Item?"
        description={`Are you sure you want to delete ${deleteConfirm.itemInfo}? This action can only be performed if the item has no stock, stock movements, or invoice references. This action cannot be undone.`}
        variant="destructive"
        confirmLabel="Delete"
        cancelLabel="Cancel"
        onConfirm={confirmDeleteItem}
        isLoading={deleteItemMutation.isPending}
      />
    </AppLayout>);}