import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import AppLayout from "@/components/layout/app-layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Separator } from "@/components/ui/separator";
import { DataTable } from "@/components/ui/data-table";
import { PermissionGuard } from "@/components/ui/permission-guard";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { AsyncVendorSelect } from "@/components/ui/async-vendor-select";
import VendorPaymentForm from "@/components/forms/vendor-payment-form";
import { IndianRupee, X, AlertCircle, Trash2, Filter, Pencil } from "lucide-react";
import { format } from "date-fns";
import { authenticatedApiRequest } from "@/lib/auth";
import { buildPaginationParams } from "@/lib/pagination";
import { PaginationOptions, PaginatedResult, PAYMENT_MODES } from "../../shared/schema";
import { logEventHandlerError, logMutationError } from "@/lib/error-logger";
import { useToast } from "@/hooks/use-toast";
import { PERMISSIONS } from "../../shared/permissions";

interface Payment {
  id: string;
  paymentDate: string;
  amount: string;
  paymentMode: string;
  notes?: string;
  paymentLinkId?: string | null;
  vendor?: {
    id: string;
    name: string;
  };
  invoice?: {
    id: string;
    invoiceNumber: string;
  } | null;
  bankAccount?: {
    id: string;
    name: string;
  } | null;
}

export default function VendorPayments() {
  const [selectedVendorFilter, setSelectedVendorFilter] = useState<string>('all');
  const [selectedVendorName, setSelectedVendorName] = useState('');
  const [dateRange, setDateRange] = useState<{ fromDate: string; toDate: string }>({ 
    fromDate: '', 
    toDate: '' 
  });
  const [paginationOptions, setPaginationOptions] = useState<PaginationOptions>({
    page: 1,
    limit: 10,
    search: "",
    sortBy: "paymentDate",
    sortOrder: "desc"
  });
  const [paymentToDelete, setPaymentToDelete] = useState<Payment | null>(null);
  const [deletePaymentDialogOpen, setDeletePaymentDialogOpen] = useState(false);
  const [editingPayment, setEditingPayment] = useState<Payment | null>(null);
  const [paymentFormOpen, setPaymentFormOpen] = useState(false);

  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Fetch all vendor payments with filters
  const { 
    data: paymentsResult, 
    isLoading, 
    isError, 
    error, 
    refetch 
  } = useQuery<PaginatedResult<Payment>>({
    queryKey: [
      "/api/payments", 
      selectedVendorFilter, 
      dateRange.fromDate, 
      dateRange.toDate, 
      paginationOptions.page, 
      paginationOptions.limit, 
      paginationOptions.sortBy, 
      paginationOptions.sortOrder,
      paginationOptions.search
    ],
    queryFn: async () => {
      const paginationParams = buildPaginationParams(paginationOptions);
      const queryParams = new URLSearchParams(paginationParams);
      queryParams.append('includeDetails', 'true');
      
      if (selectedVendorFilter && selectedVendorFilter !== 'all') {
        queryParams.append('vendorId', selectedVendorFilter);
      }
      if (dateRange.fromDate) {
        queryParams.append('fromDate', dateRange.fromDate);
      }
      if (dateRange.toDate) {
        queryParams.append('toDate', dateRange.toDate);
      }
      
      const response = await authenticatedApiRequest("GET", `/api/payments?${queryParams.toString()}`);
      return response.json();
    },
  });

  // Extract paginated data and metadata
  const payments = paymentsResult?.data || [];
  const paginationMetadata = paymentsResult?.pagination;

  // Delete payment mutation
  const deletePaymentMutation = useMutation({
    mutationFn: async (paymentId: string) => {
      const response = await authenticatedApiRequest("DELETE", `/api/payments/${paymentId}`);
      // 204 No Content doesn't have a body
      if (response.status === 204) {
        return true;
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/payments"] });
      queryClient.invalidateQueries({ queryKey: ["/api/vendors"] });
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/kpis"] });
      queryClient.invalidateQueries({ queryKey: ["/api/purchase-invoices"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ledgers/cashbook"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ledgers/bankbook"] });
      queryClient.invalidateQueries({ queryKey: ["/api/bank-accounts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ledgers/vendor"] });
      toast({
        title: "Payment deleted",
        description: "Payment deleted successfully",
      });
      setDeletePaymentDialogOpen(false);
      setPaymentToDelete(null);
    },
    onError: (error: any) => {
      logMutationError(error, 'deletePayment');
      
      // Check if this is a utilization-related error
      const isUtilizationError = error.message && 
        (error.message.includes('utilized') || error.message.includes('advance payment'));
      
      toast({
        title: isUtilizationError ? "Cannot Delete Payment" : "Error",
        description: error.message || "Failed to delete payment",
        variant: "destructive",
      });
    },
  });

  // Event Handlers
  const handleEditPayment = async (payment: Payment) => {
    try {
      if (!payment || !payment.id) {
        throw new Error('Invalid payment data');
      }
      
      // Check if this is a bulk payment (has paymentLinkId)
      if (payment.paymentLinkId) {
        // Fetch all related payments with the same paymentLinkId
        const response = await authenticatedApiRequest('GET', `/api/payments?paymentLinkId=${payment.paymentLinkId}&includeDetails=true`);
        const relatedPayments: Payment[] = await response.json();
        
        // Calculate total amount across all related payments
        const totalAmount = relatedPayments.reduce((sum, p) => sum + parseFloat(p.amount), 0).toFixed(2);
        
        // Set editing payment with aggregated data
        setEditingPayment({
          ...payment,
          amount: totalAmount,
          // Mark as bulk edit by preserving paymentLinkId
        });
      } else {
        setEditingPayment(payment);
      }
      
      setPaymentFormOpen(true);
    } catch (error) {
      logEventHandlerError(error, 'handleEditPayment', { paymentId: payment?.id });
      toast({
        title: "Error",
        description: "Failed to open edit dialog",
        variant: "destructive",
      });
    }
  };

  const handleDeletePayment = (payment: Payment) => {
    try {
      if (!payment || !payment.id) {
        throw new Error('Invalid payment data');
      }
      
      // Prevent deletion of auto-applied ON_ACCOUNT payments
      if (payment.paymentMode === PAYMENT_MODES.ON_ACCOUNT && payment.invoice?.id) {
        toast({
          title: "Cannot Delete Auto-Applied Payment",
          description: "Auto-applied payments can only be deleted by deleting the associated invoice.",
          variant: "destructive",
        });
        return;
      }
      
      setPaymentToDelete(payment);
      setDeletePaymentDialogOpen(true);
    } catch (error) {
      logEventHandlerError(error, 'handleDeletePayment', { paymentId: payment?.id });
      toast({
        title: "Error",
        description: "Failed to open delete dialog",
        variant: "destructive",
      });
    }
  };

  const handleConfirmDelete = async () => {
    try {
      if (!paymentToDelete || !paymentToDelete.id) {
        throw new Error('No payment selected for deletion');
      }
      await deletePaymentMutation.mutateAsync(paymentToDelete.id);
    } catch (error) {
      logEventHandlerError(error, 'handleConfirmDelete', { paymentId: paymentToDelete?.id });
    }
  };

  const handlePageChange = (newPage: number) => {
    setPaginationOptions(prev => ({ ...prev, page: newPage }));
  };

  const handlePageSizeChange = (newPageSize: number) => {
    setPaginationOptions(prev => ({ ...prev, limit: newPageSize, page: 1 }));
  };

  const handleSortChange = (sortBy: string, sortOrder: string) => {
    setPaginationOptions(prev => ({ 
      ...prev, 
      sortBy, 
      sortOrder: sortOrder as 'asc' | 'desc',
      page: 1 
    }));
  };

  const handleSearchChange = (search: string) => {
    setPaginationOptions(prev => ({ ...prev, search, page: 1 }));
  };

  const handleClearFilters = () => {
    setSelectedVendorFilter('all');
    setSelectedVendorName('');
    setDateRange({ fromDate: '', toDate: '' });
    setPaginationOptions({
      page: 1,
      limit: 10,
      search: "",
      sortBy: "paymentDate",
      sortOrder: "desc"
    });
  };

  const handleRefresh = async () => {
    await refetch();
  };

  // Reset pagination when filters change
  useEffect(() => {
    setPaginationOptions(prev => ({ ...prev, page: 1 }));
  }, [selectedVendorFilter, dateRange.fromDate, dateRange.toDate, paginationOptions.search]);

  // Column Definitions
  const columns = [
    {
      accessorKey: "paymentDate",
      header: "Date",
      cell: (value: string, item: Payment) => {
        if (!value) return <div className="font-medium">-</div>;
        try {
          const date = new Date(value);
          if (isNaN(date.getTime())) return <div className="font-medium">Invalid</div>;
          return <div className="font-medium">{format(date, "dd/MM/yyyy")}</div>;
        } catch {
          return <div className="font-medium">Invalid</div>;
        }
      },
      enableSorting: true,
    },
    {
      accessorKey: "vendor",
      header: "Vendor",
      cell: (value: any, item: Payment) => value?.name || "Unknown",
    },
    {
      accessorKey: "amount",
      header: "Amount",
      cell: (value: string, item: Payment) => {
        if (!value) return <span className="font-semibold">₹0.00</span>;
        const numValue = parseFloat(value);
        if (isNaN(numValue)) return <span className="font-semibold">-</span>;
        
        // Check if this is a bulk payment
        const isBulkPayment = !!item.paymentLinkId;
        const bulkPaymentCount = isBulkPayment ? payments.filter(p => p.paymentLinkId === item.paymentLinkId).length : 0;
        
        return (
          <div className="flex flex-col gap-1">
            <span className="font-semibold">
              ₹{numValue.toLocaleString("en-IN")}
            </span>
            {isBulkPayment && bulkPaymentCount > 1 && (
              <Badge variant="outline" className="text-xs w-fit">
                Bulk ({bulkPaymentCount} entries)
              </Badge>
            )}
          </div>
        );
      },
      enableSorting: true,
    },
    {
      accessorKey: "invoice",
      header: "Invoice",
      cell: (value: any, item: Payment) => (
        value ? (
          <span className="text-sm">{value.invoiceNumber}</span>
        ) : (
          <Badge variant="secondary">On Account</Badge>
        )
      ),
      hideOnMobile: true,
    },
    {
      accessorKey: "paymentMode",
      header: "Payment Mode",
      cell: (value: string, item: Payment) => <Badge variant="secondary">{value}</Badge>,
      hideOnMobile: true,
    },
    {
      accessorKey: "bankAccount",
      header: "Bank Account",
      cell: (value: any, item: Payment) => value?.name || "-",
      hideOnMobile: true,
    },
    {
      accessorKey: "notes",
      header: "Notes",
      cell: (value: string, item: Payment) => (
        <span className="text-sm text-muted-foreground">{value || "-"}</span>
      ),
      hideOnMobile: true,
    },
    {
      accessorKey: "id",
      header: "Actions",
      cell: (value: string, item: Payment) => (
        <div className="flex items-center gap-2">
          {item.paymentMode === PAYMENT_MODES.ON_ACCOUNT && item.invoice?.id ? (
            <span className="text-xs text-muted-foreground" title="Auto-applied payments can only be modified by editing or deleting the associated invoice">
              Auto-applied
            </span>
          ) : (
            <>
              <PermissionGuard permission={PERMISSIONS.CREATE_PAYMENTS}>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleEditPayment(item)}
                  data-testid={`button-edit-payment-${value}`}
                >
                  <Pencil className="h-4 w-4" />
                </Button>
              </PermissionGuard>
              <PermissionGuard permission={PERMISSIONS.DELETE_PAYMENTS}>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleDeletePayment(item)}
                  disabled={deletePaymentMutation.isPending}
                  className="text-destructive hover:text-destructive"
                  data-testid={`button-delete-payment-${value}`}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </PermissionGuard>
            </>
          )}
        </div>
      ),
    },
  ];

  // Check if any filter is active
  const hasActiveFilters = 
    paginationOptions.search !== "" ||
    selectedVendorFilter !== 'all' ||
    !!dateRange.fromDate ||
    !!dateRange.toDate;

  if (isLoading) {
    return (
      <AppLayout>
        <div className="flex-1 p-3 sm:p-4 lg:p-5">
          <div className="space-y-4 sm:space-y-5">
            {/* Header skeleton */}
            <div className="h-8 w-64 bg-muted animate-pulse rounded" />
            
            {/* Filters skeleton */}
            <Card>
              <CardContent className="p-6">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-10 bg-muted animate-pulse rounded" />
                  ))}
                </div>
              </CardContent>
            </Card>
            
            {/* Table skeleton */}
            <Card>
              <CardContent className="p-6">
                <div className="space-y-4">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <div key={i} className="h-12 bg-muted animate-pulse rounded" />
                  ))}
                </div>
              </CardContent>
            </Card>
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
              <h1 className="text-xl sm:text-2xl font-semibold text-foreground heading-page">
                Vendor Payments
              </h1>
              <p className="text-xs sm:text-sm text-muted-foreground">
                View and manage all payments to vendors, including on-account payments
              </p>
            </div>
          </div>
        </header>

        <Separator className="my-0" />

        {/* Content */}
        <main className="flex-1 overflow-auto p-3 sm:p-4 space-y-4 sm:space-y-5">
          {/* Filters Card */}
          <Card shadow="md">
            <CardHeader>
              <CardTitle className="text-base sm:text-lg flex items-center gap-2">
                <Filter className="h-5 w-5" />
                Filters
              </CardTitle>
            </CardHeader>
            <CardContent>
              {/* Filter Inputs */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-4">
                {/* Search Input */}
                <div className="space-y-2">
                  <Label htmlFor="search">Search</Label>
                  <Input
                    id="search"
                    placeholder="Search payments..."
                    value={paginationOptions.search}
                    onChange={(e) => handleSearchChange(e.target.value)}
                  />
                </div>

                {/* Vendor Filter */}
                <div className="space-y-2">
                  <Label htmlFor="vendor-filter">Vendor</Label>
                  <AsyncVendorSelect
                    value={selectedVendorFilter === 'all' ? '' : selectedVendorFilter}
                    onChange={(vendorId, vendorName) => {
                      setSelectedVendorFilter(vendorId || 'all');
                      setSelectedVendorName(vendorName || '');
                    }}
                    placeholder="All Vendors"
                    className="w-full"
                  />
                </div>

                {/* From Date */}
                <div className="space-y-2">
                  <Label htmlFor="from-date">From Date</Label>
                  <Input
                    id="from-date"
                    type="date"
                    value={dateRange.fromDate}
                    onChange={(e) => setDateRange(prev => ({ ...prev, fromDate: e.target.value }))}
                    max={dateRange.toDate || undefined}
                  />
                </div>

                {/* To Date */}
                <div className="space-y-2">
                  <Label htmlFor="to-date">To Date</Label>
                  <Input
                    id="to-date"
                    type="date"
                    value={dateRange.toDate}
                    onChange={(e) => setDateRange(prev => ({ ...prev, toDate: e.target.value }))}
                    min={dateRange.fromDate || undefined}
                  />
                </div>
              </div>

              {/* Active Filters Display */}
              {hasActiveFilters && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm text-muted-foreground">Active filters:</span>
                  
                  {paginationOptions.search && (
                    <Badge variant="secondary" className="gap-1">
                      Search: {paginationOptions.search}
                      <button
                        onClick={() => handleSearchChange("")}
                        className="ml-1 hover:bg-secondary-foreground/20 rounded-full"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </Badge>
                  )}
                  
                  {selectedVendorFilter && selectedVendorFilter !== 'all' && (
                    <Badge variant="secondary" className="gap-1">
                      Vendor: {selectedVendorName || "Unknown"}
                      <button
                        onClick={() => {
                          setSelectedVendorFilter("all");
                          setSelectedVendorName("");
                        }}
                        className="ml-1 hover:bg-secondary-foreground/20 rounded-full"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </Badge>
                  )}
                  
                  {(dateRange.fromDate || dateRange.toDate) && (
                    <Badge variant="secondary" className="gap-1">
                      Date: {(() => {
                        const from = dateRange.fromDate 
                          ? (() => {
                              try {
                                const d = new Date(dateRange.fromDate);
                                return isNaN(d.getTime()) ? '...' : format(d, 'dd/MM/yyyy');
                              } catch {
                                return '...';
                              }
                            })()
                          : '...';
                        const to = dateRange.toDate 
                          ? (() => {
                              try {
                                const d = new Date(dateRange.toDate);
                                return isNaN(d.getTime()) ? '...' : format(d, 'dd/MM/yyyy');
                              } catch {
                                return '...';
                              }
                            })()
                          : '...';
                        return `${from} - ${to}`;
                      })()}
                      <button
                        onClick={() => setDateRange({ fromDate: '', toDate: '' })}
                        className="ml-1 hover:bg-secondary-foreground/20 rounded-full"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </Badge>
                  )}

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleClearFilters}
                    className="h-6 text-xs"
                  >
                    <X className="h-3 w-3 mr-1" />
                    Clear All
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          <Separator />

          {/* Payments Table Card */}
          <Card shadow="md">
            <CardHeader>
              <CardTitle className="text-base sm:text-lg">Payments</CardTitle>
              <p className="text-xs sm:text-sm text-muted-foreground mt-2">
                All recorded payments to vendors
              </p>
            </CardHeader>
            <CardContent>
              {isError ? (
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4" />
                  <AlertTitle>Error loading payments</AlertTitle>
                  <AlertDescription className="flex items-center justify-between">
                    <span>{error instanceof Error ? error.message : "Failed to fetch payments. Please try again."}</span>
                    <Button 
                      variant="outline" 
                      size="sm" 
                      onClick={() => refetch()}
                      className="ml-4"
                    >
                      Retry
                    </Button>
                  </AlertDescription>
                </Alert>
              ) : (
                <DataTable
                  data={payments}
                  columns={columns}
                  paginationMetadata={paginationMetadata}
                  onPageChange={handlePageChange}
                  onPageSizeChange={handlePageSizeChange}
                  onSortChange={handleSortChange}
                  onSearchChange={handleSearchChange}
                  isLoading={isLoading}
                  emptyStateIcon={IndianRupee}
                  emptyStateTitle="No payments found"
                  searchTerm={paginationOptions.search}
                  hasActiveFilters={hasActiveFilters}
                  onRefresh={handleRefresh}
                  enableSwipeToDelete={true}
                  onSwipeDelete={handleDeletePayment}
                />
              )}
            </CardContent>
          </Card>
        </main>
      </div>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={deletePaymentDialogOpen} onOpenChange={setDeletePaymentDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Payment?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete this payment? This action cannot be undone and will affect ledgers, balances, and related invoices if linked.
              {paymentToDelete && (
                <div className="mt-4 space-y-2 p-3 bg-muted rounded-md">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Vendor:</span>
                    <span className="font-medium">{paymentToDelete.vendor?.name || "Unknown"}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Amount:</span>
                    <span className="font-medium">
                      {(() => {
                        const numValue = parseFloat(paymentToDelete.amount);
                        return isNaN(numValue) ? "-" : `₹${numValue.toLocaleString("en-IN")}`;
                      })()}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Date:</span>
                    <span className="font-medium">
                      {(() => {
                        if (!paymentToDelete.paymentDate) return "-";
                        try {
                          const date = new Date(paymentToDelete.paymentDate);
                          return isNaN(date.getTime()) ? "Invalid" : format(date, "dd/MM/yyyy");
                        } catch {
                          return "Invalid";
                        }
                      })()}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Payment Mode:</span>
                    <span className="font-medium">{paymentToDelete.paymentMode || "-"}</span>
                  </div>
                  {paymentToDelete.invoice && (
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Invoice:</span>
                      <span className="font-medium">{paymentToDelete.invoice.invoiceNumber}</span>
                    </div>
                  )}
                </div>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletePaymentMutation.isPending}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              disabled={deletePaymentMutation.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deletePaymentMutation.isPending ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Vendor Payment Form for Editing */}
      <VendorPaymentForm
        open={paymentFormOpen}
        onOpenChange={(open) => {
          setPaymentFormOpen(open);
          if (!open) {
            setEditingPayment(null);
          }
        }}
        vendorId={editingPayment?.vendor?.id}
        vendorName={editingPayment?.vendor?.name}
        paymentId={editingPayment?.id}
        initialData={editingPayment}
        isBulkEdit={!!editingPayment?.paymentLinkId}
        bulkPaymentLinkId={editingPayment?.paymentLinkId || undefined}
      />
    </AppLayout>
  );
}
