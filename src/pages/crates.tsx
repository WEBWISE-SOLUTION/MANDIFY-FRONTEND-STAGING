import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import AppLayout from "@/components/layout/app-layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { type PaginationOptions, type PaginatedResult, type CrateTransactionWithParty, CRATE_TRANSACTION_TYPES } from "../../shared/schema";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { SkeletonCard, SkeletonTable } from "@/components/ui/skeleton-loaders";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useToast } from "@/hooks/use-toast";
import { authenticatedApiRequest } from "@/lib/auth";
import { z } from "zod";
import { 
  Plus, 
  Package, 
  ArrowUpCircle, 
  ArrowDownCircle, 
  Users, 
  TrendingUp,
  Calendar,
  AlertTriangle,
  Pencil,
  Trash2
} from "lucide-react";
import { AsyncVendorSelect } from "@/components/ui/async-vendor-select";
import { AsyncRetailerSelect } from "@/components/ui/async-retailer-select";
import { format } from "date-fns";
import { buildPaginationParams } from "@/lib/pagination";

const crateTransactionSchema = z.object({
  partyType: z.enum(["retailer", "vendor"]),
  retailerId: z.string().optional(),
  vendorId: z.string().optional(),
  transactionType: z.enum([CRATE_TRANSACTION_TYPES.ISSUED, CRATE_TRANSACTION_TYPES.RETURNED]),
  quantity: z.number().min(1, "Quantity must be at least 1"),
  transactionDate: z.string().min(1, "Transaction date is required"),
  salesInvoiceId: z.string().optional(),
  purchaseInvoiceId: z.string().optional(),
  notes: z.string().optional(),
}).superRefine((data, ctx) => {
  // Ensure retailerId is provided when partyType is 'retailer'
  if (data.partyType === 'retailer' && !data.retailerId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Retailer selection is required",
      path: ["retailerId"]
    });
  }
  // Ensure vendorId is provided when partyType is 'vendor'
  if (data.partyType === 'vendor' && !data.vendorId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Vendor selection is required",
      path: ["vendorId"]
    });
  }
});

type CrateTransactionFormData = z.infer<typeof crateTransactionSchema>;

export default function CrateManagement() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingTransaction, setEditingTransaction] = useState<CrateTransactionWithParty | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [transactionToDelete, setTransactionToDelete] = useState<CrateTransactionWithParty | null>(null);
  const [paginationOptions, setPaginationOptions] = useState<PaginationOptions>({
    page: 1,
    limit: 10,
    search: "",
    sortBy: "",
    sortOrder: "desc",
  });
  const [selectedRetailer, setSelectedRetailer] = useState("all");
  const [selectedTransactionType, setSelectedTransactionType] = useState("all");
  const [selectedPartyType, setSelectedPartyType] = useState("all");
  const [partyBalancesPaginationOptions, setPartyBalancesPaginationOptions] = useState<PaginationOptions>({
    page: 1,
    limit: 10,
    search: "",
    sortBy: "",
    sortOrder: "desc",
  });
  const [selectedBalancePartyType, setSelectedBalancePartyType] = useState("all");
  const [selectedBalanceStatus, setSelectedBalanceStatus] = useState("all");
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const form = useForm<CrateTransactionFormData>({
    resolver: zodResolver(crateTransactionSchema),
    defaultValues: {
      partyType: "retailer",
      retailerId: "",
      vendorId: "",
      transactionType: CRATE_TRANSACTION_TYPES.ISSUED,
      quantity: 1,
      transactionDate: format(new Date(), "yyyy-MM-dd"),
      salesInvoiceId: "",
      purchaseInvoiceId: "",
      notes: "",
    },
  });

  // Fetch data
  const { data: transactionsResult, isLoading: transactionsLoading, isFetching: transactionsFetching, isError, error } = useQuery<PaginatedResult<CrateTransactionWithParty>>({
    queryKey: ["/api/crate-transactions", paginationOptions, selectedRetailer, selectedTransactionType, selectedPartyType],
    placeholderData: (prevData) => prevData,
    queryFn: async () => {
      const params = buildPaginationParams(paginationOptions);
      
      // Add party type filter
      if (selectedPartyType !== "all") {
        params.append("partyType", selectedPartyType);
      }
      
      // Add retailer filter
      if (selectedRetailer !== "all") {
        params.append("retailerId", selectedRetailer);
      }
      
      // Add transaction type filter
      if (selectedTransactionType !== "all") {
        params.append("type", selectedTransactionType.toLowerCase());
      }
      
      const response = await authenticatedApiRequest("GET", `/api/crate-transactions?${params.toString()}`);
      return response.json();
    },
  });

  const { data: retailersResult, isLoading: retailersLoading } = useQuery<PaginatedResult<any>>({
    queryKey: ["/api/retailers"],
    queryFn: async () => {
      const params = buildPaginationParams({ page: 1, limit: 100 });
      const response = await authenticatedApiRequest("GET", `/api/retailers?${params.toString()}`);
      return response.json();
    },
  });
  const retailers = retailersResult?.data || [];

  const { data: vendorsResult, isLoading: vendorsLoading } = useQuery<PaginatedResult<any>>({
    queryKey: ["/api/vendors"],
    queryFn: async () => {
      const params = buildPaginationParams({ page: 1, limit: 100 });
      const response = await authenticatedApiRequest("GET", `/api/vendors?${params.toString()}`);
      return response.json();
    },
  });
  const vendors = vendorsResult?.data || [];

  const { data: salesInvoicesResult } = useQuery<PaginatedResult<any>>({
    queryKey: ["/api/sales-invoices"],
    queryFn: async () => {
      const params = buildPaginationParams(paginationOptions);
      const response = await authenticatedApiRequest("GET", `/api/sales-invoices?${params.toString()}`);
      return response.json();
    },
  });
  const salesInvoices = salesInvoicesResult?.data || [];

  const { data: purchaseInvoicesResult } = useQuery<PaginatedResult<any>>({
    queryKey: ["/api/purchase-invoices"],
    queryFn: async () => {
      const params = buildPaginationParams({ page: 1, limit: 100 });
      const response = await authenticatedApiRequest("GET", `/api/purchase-invoices?${params.toString()}`);
      return response.json();
    },
  });
  const purchaseInvoices = purchaseInvoicesResult?.data || [];

  // Create crate transaction
  const createTransactionMutation = useMutation({
    mutationFn: async (data: CrateTransactionFormData) => {
      const transactionData = {
        ...data,
        salesInvoiceId: data.salesInvoiceId || null,
        purchaseInvoiceId: data.purchaseInvoiceId || null,
        // Remove the party ID that doesn't match partyType
        retailerId: data.partyType === 'retailer' ? data.retailerId : null,
        vendorId: data.partyType === 'vendor' ? data.vendorId : null,
      };
      const response = await authenticatedApiRequest("POST", "/api/crate-transactions", transactionData);
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: "Crate transaction recorded",
        description: "Crate transaction has been recorded successfully",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/crate-transactions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/retailers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/vendors"] });
      setDialogOpen(false);
      form.reset();
    },
    onError: (error) => {
      toast({
        title: "Error",
        description: error instanceof Error ? error.message : "Failed to record crate transaction",
        variant: "destructive",
      });
    },
  });

  const updateTransactionMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: CrateTransactionFormData }) => {
      const transactionData = {
        ...data,
        salesInvoiceId: data.salesInvoiceId || null,
        purchaseInvoiceId: data.purchaseInvoiceId || null,
        retailerId: data.partyType === 'retailer' ? data.retailerId : null,
        vendorId: data.partyType === 'vendor' ? data.vendorId : null,
      };
      const response = await authenticatedApiRequest("PUT", `/api/crate-transactions/${id}`, transactionData);
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: "Transaction updated",
        description: "Crate transaction has been updated successfully",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/crate-transactions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/retailers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/vendors"] });
      setDialogOpen(false);
      setEditingTransaction(null);
      form.reset();
    },
    onError: (error) => {
      toast({
        title: "Error",
        description: error instanceof Error ? error.message : "Failed to update crate transaction",
        variant: "destructive",
      });
    },
  });

  const deleteTransactionMutation = useMutation({
    mutationFn: async (id: string) => {
      await authenticatedApiRequest("DELETE", `/api/crate-transactions/${id}`);
    },
    onSuccess: () => {
      toast({
        title: "Transaction deleted",
        description: "Crate transaction has been deleted successfully",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/crate-transactions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/retailers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/vendors"] });
      setDeleteDialogOpen(false);
      setTransactionToDelete(null);
    },
    onError: (error) => {
      toast({
        title: "Error",
        description: error instanceof Error ? error.message : "Failed to delete crate transaction",
        variant: "destructive",
      });
    },
  });

  // Pagination handlers
  const handlePageChange = (page: number) => {
    setPaginationOptions(prev => ({ ...prev, page }));
  };

  const handlePageSizeChange = (limit: number) => {
    setPaginationOptions(prev => ({ ...prev, limit, page: 1 }));
  };

  const handleSearchChange = (search: string) => {
    setPaginationOptions(prev => ({ ...prev, search, page: 1 }));
  };

  const handleSortChange = (sortBy: string, sortOrder: string) => {
    setPaginationOptions(prev => ({ ...prev, sortBy, sortOrder: sortOrder as 'asc' | 'desc' }));
  };

  const handleRetailerFilterChange = (retailer: string) => {
    setSelectedRetailer(retailer);
    setPaginationOptions(prev => ({ ...prev, page: 1 }));
  };

  const handleTransactionTypeFilterChange = (transactionType: string) => {
    setSelectedTransactionType(transactionType);
    setPaginationOptions(prev => ({ ...prev, page: 1 }));
  };

  const handlePartyTypeFilterChange = (partyType: string) => {
    setSelectedPartyType(partyType);
    setPaginationOptions(prev => ({ ...prev, page: 1 }));
  };

  const handleBalancePageChange = (page: number) => {
    setPartyBalancesPaginationOptions(prev => ({ ...prev, page }));
  };

  const handleBalancePageSizeChange = (limit: number) => {
    setPartyBalancesPaginationOptions(prev => ({ ...prev, limit, page: 1 }));
  };

  const handleBalanceSearchChange = (search: string) => {
    setPartyBalancesPaginationOptions(prev => ({ ...prev, search, page: 1 }));
  };

  const handleBalanceSortChange = (sortBy: string, sortOrder: string) => {
    setPartyBalancesPaginationOptions(prev => ({ 
      ...prev, 
      sortBy, 
      sortOrder: sortOrder as "asc" | "desc"
    }));
  };

  const handleBalancePartyTypeFilterChange = (partyType: string) => {
    setSelectedBalancePartyType(partyType);
    setPartyBalancesPaginationOptions(prev => ({ ...prev, page: 1 }));
  };

  const handleBalanceStatusFilterChange = (status: string) => {
    setSelectedBalanceStatus(status);
    setPartyBalancesPaginationOptions(prev => ({ ...prev, page: 1 }));
  };

  const handleCreateTransaction = () => {
    form.reset({
      partyType: "retailer",
      retailerId: "",
      vendorId: "",
      transactionType: CRATE_TRANSACTION_TYPES.ISSUED,
      quantity: 1,
      transactionDate: format(new Date(), "yyyy-MM-dd"),
      salesInvoiceId: "",
      purchaseInvoiceId: "",
      notes: "",
    });
    setDialogOpen(true);
  };

  const onSubmit = (data: CrateTransactionFormData) => {
    if (editingTransaction) {
      updateTransactionMutation.mutate({ id: editingTransaction.id, data });
    } else {
      createTransactionMutation.mutate(data);
    }
  };

  const handleEdit = (transaction: CrateTransactionWithParty) => {
    setEditingTransaction(transaction);
    form.reset({
      partyType: transaction.partyType as "retailer" | "vendor",
      retailerId: transaction.retailerId || "",
      vendorId: transaction.vendorId || "",
      transactionType: transaction.transactionType as typeof CRATE_TRANSACTION_TYPES.ISSUED | typeof CRATE_TRANSACTION_TYPES.RETURNED,
      quantity: transaction.quantity,
      transactionDate: format(new Date(transaction.transactionDate), "yyyy-MM-dd"),
      salesInvoiceId: transaction.salesInvoiceId || "",
      purchaseInvoiceId: transaction.purchaseInvoiceId || "",
      notes: transaction.notes || "",
    });
    setDialogOpen(true);
  };

  const handleDelete = (transaction: CrateTransactionWithParty) => {
    setTransactionToDelete(transaction);
    setDeleteDialogOpen(true);
  };

  const confirmDelete = () => {
    if (transactionToDelete) {
      deleteTransactionMutation.mutate(transactionToDelete.id);
    }
  };

  const handleDialogClose = () => {
    setDialogOpen(false);
    setEditingTransaction(null);
    form.reset();
  };

  const getRetailerName = (retailerId: string) => {
    const retailer = retailers.find((r: any) => r.id === retailerId);
    return retailer?.name || "Unknown Retailer";
  };

  const getVendorName = (vendorId: string) => {
    const vendor = vendors.find((v: any) => v.id === vendorId);
    return vendor?.name || "Unknown Vendor";
  };

  const getPartyName = (transaction: any) => {
    if (transaction.partyType === 'vendor' && transaction.vendorId) {
      return getVendorName(transaction.vendorId);
    }
    if (transaction.partyType === 'retailer' && transaction.retailerId) {
      return getRetailerName(transaction.retailerId);
    }
    return "Unknown Party";
  };

  const getSalesInvoiceNumber = (invoiceId: string) => {
    const invoice = salesInvoices.find((i: any) => i.id === invoiceId);
    return invoice?.invoiceNumber || "N/A";
  };

  const getPurchaseInvoiceNumber = (invoiceId: string) => {
    const invoice = purchaseInvoices.find((i: any) => i.id === invoiceId);
    return invoice?.invoiceNumber || "N/A";
  };

  const getTransactionTypeColor = (type: string) => {
    if (type === CRATE_TRANSACTION_TYPES.ISSUED) return "bg-primary";
    return "bg-success"; // Returned
  };

  const getTransactionTypeIcon = (type: string) => {
    if (type === CRATE_TRANSACTION_TYPES.ISSUED) return <ArrowUpCircle className="h-4 w-4" />;
    return <ArrowDownCircle className="h-4 w-4" />; // Returned
  };

  // Extract transactions and metadata from paginated result
  const crateTransactions = transactionsResult?.data || [];
  const paginationMetadata = transactionsResult?.pagination;

  // Combine retailer and vendor crate balances
  const retailerCrateBalances = retailers.map((retailer: any) => ({
    ...retailer,
    partyType: 'Retailer',
    balance: retailer.crateBalance || 0,
  }));

  const vendorCrateBalances = vendors.map((vendor: any) => ({
    ...vendor,
    partyType: 'Vendor',
    balance: vendor.crateBalance || 0,
  }));

  const allPartyBalances = [...retailerCrateBalances, ...vendorCrateBalances];

  // Client-side filtering and pagination for party balances
  const getFilteredAndPaginatedBalances = () => {
    let filtered = [...allPartyBalances];

    // Apply search filter
    if (partyBalancesPaginationOptions.search) {
      const searchLower = partyBalancesPaginationOptions.search.toLowerCase();
      filtered = filtered.filter(party => 
        party.name.toLowerCase().includes(searchLower)
      );
    }

    // Apply party type filter
    if (selectedBalancePartyType !== "all") {
      filtered = filtered.filter(party => 
        party.partyType === selectedBalancePartyType
      );
    }

    // Apply balance status filter
    if (selectedBalanceStatus !== "all") {
      if (selectedBalanceStatus === "outstanding") {
        filtered = filtered.filter(party => party.balance > 0);
      } else if (selectedBalanceStatus === "settled") {
        filtered = filtered.filter(party => party.balance === 0);
      } else if (selectedBalanceStatus === "excess") {
        filtered = filtered.filter(party => party.balance < 0);
      }
    }

    // Apply sorting
    if (partyBalancesPaginationOptions.sortBy) {
      const sortBy = partyBalancesPaginationOptions.sortBy;
      const sortOrder = (partyBalancesPaginationOptions.sortOrder || "asc") === "asc" ? 1 : -1;
      
      filtered.sort((a: any, b: any) => {
        const aVal = a[sortBy];
        const bVal = b[sortBy];
        
        if (typeof aVal === 'string' || typeof bVal === 'string') {
          const aStr = (aVal ?? '').toString();
          const bStr = (bVal ?? '').toString();
          return sortOrder * aStr.localeCompare(bStr);
        }
        const aNum = Number(aVal) || 0;
        const bNum = Number(bVal) || 0;
        return sortOrder * (aNum - bNum);
      });
    }

    // Calculate pagination
    const total = filtered.length;
    const page = partyBalancesPaginationOptions.page || 1;
    const limit = partyBalancesPaginationOptions.limit || 10;
    const totalPages = Math.ceil(total / limit);
    const startIndex = (page - 1) * limit;
    const endIndex = page * limit;
    const paginatedData = filtered.slice(startIndex, endIndex);

    const paginationMetadata = {
      page,
      limit,
      total,
      totalPages,
      hasNext: page < totalPages,
      hasPrevious: page > 1,
    };

    return { paginatedData, paginationMetadata };
  };

  const { paginatedData: paginatedBalances, paginationMetadata: balancesPaginationMetadata } = getFilteredAndPaginatedBalances();

  // Define transactions table columns
  const transactionColumns = [
    {
      accessorKey: "transactionDate",
      header: "Date",
      cell: (value: string) => format(new Date(value), "dd/MM/yyyy"),
    },
    {
      accessorKey: "partyType",
      header: "Party Type",
      cell: (value: string) => (
        <Badge variant="outline">
          {value === 'retailer' ? 'Retailer' : 'Vendor'}
        </Badge>
      ),
    },
    {
      accessorKey: "retailerId",
      header: "Party Name",
      cell: (value: string, row: any) => getPartyName(row),
    },
    {
      accessorKey: "transactionType",
      header: "Type",
      cell: (value: string) => (
        <div className="flex items-center space-x-2">
          {getTransactionTypeIcon(value)}
          <Badge className={getTransactionTypeColor(value)}>
            {value}
          </Badge>
        </div>
      ),
    },
    {
      accessorKey: "quantity",
      header: "Quantity",
      cell: (value: string) => <div className="font-medium">{value} crates</div>,
    },
    {
      accessorKey: "salesInvoiceId",
      header: "Related Invoice",
      cell: (value: string, row: any) => {
        if (row.salesInvoiceId) return getSalesInvoiceNumber(row.salesInvoiceId);
        if (row.purchaseInvoiceId) return getPurchaseInvoiceNumber(row.purchaseInvoiceId);
        return "-";
      },
    },
    {
      accessorKey: "notes",
      header: "Notes",
      cell: (value: string) => value || "-",
    },
    {
      accessorKey: "actions",
      header: "Actions",
      cell: (_value: string, row: any) => (
        <div className="flex items-center space-x-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => handleEdit(row)}
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => handleDelete(row)}
          >
            <Trash2 className="h-4 w-4 text-destructive" />
          </Button>
        </div>
      ),
    },
  ];

  // Define party balances table columns
  const balanceColumns = [
    {
      accessorKey: "partyType",
      header: "Type",
      cell: (value: string) => (
        <Badge variant={value === 'Retailer' ? 'default' : 'secondary'}>
          {value}
        </Badge>
      ),
    },
    {
      accessorKey: "name",
      header: "Party Name",
      enableSorting: true,
      cell: (value: string) => <div className="font-medium">{value}</div>,
    },
    {
      accessorKey: "balance",
      header: "Crate Balance",
      enableSorting: true,
      cell: (value: number) => (
        <div className={`font-medium ${value > 0 ? 'text-warning' : value < 0 ? 'text-destructive' : 'text-muted-foreground'}`}>
          {value} crates
        </div>
      ),
    },
    {
      accessorKey: "balanceStatus",
      header: "Status",
      cell: (value: any, row: any) => {
        const balance = row.balance;
        if (balance > 0) {
          return (
            <div className="flex items-center space-x-1">
              <AlertTriangle className="h-4 w-4 text-warning" />
              <Badge variant="destructive">Outstanding</Badge>
            </div>
          );
        } else if (balance < 0) {
          return <Badge variant="secondary">Excess Return</Badge>;
        } else {
          return <Badge variant="default">Settled</Badge>;
        }
      },
    },
  ];

  // Calculate summary stats using server totals
  const totalTransactions = paginationMetadata?.total || 0;
  // Note: Crate aggregates removed as they would be misleading from current page only
  // Consider adding /api/crate-transactions/stats endpoint for accurate totals with same filters

  if (transactionsLoading) {
    return (
      <AppLayout>
        <div className="flex-1 p-3 sm:p-4 lg:p-5">
          <div className="space-y-4">
            <SkeletonCard />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              {[1, 2, 3, 4].map((i) => (
                <SkeletonCard key={i} />
              ))}
            </div>
            <SkeletonTable rows={8} columns={6} showHeader={true} />
          </div>
        </div>
      </AppLayout>
    );
  }

  if (isError) {
    return (
      <AppLayout>
        <div className="flex-1 p-3 sm:p-4 lg:p-5">
          <div className="text-center py-12">
            <h2 className="text-2xl font-bold text-destructive mb-4">Error Loading Crate Transactions</h2>
            <p className="text-muted-foreground mb-6">
              {error instanceof Error ? error.message : "Failed to load crate transactions. Please try again."}
            </p>
            <Button onClick={() => window.location.reload()}>
              Retry
            </Button>
          </div>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="flex-1 flex flex-col">
        {/* Header */}
        <header className="bg-card border-b border-border px-4 sm:px-4 py-2">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-xl sm:text-2xl font-semibold text-foreground">Crate Management</h2>
              <p className="text-xs sm:text-sm text-muted-foreground">
                Track crate transactions with retailers and vendors
              </p>
            </div>
            <Button onClick={handleCreateTransaction} data-testid="button-add-transaction" className="w-full sm:w-auto">
              <Plus className="h-4 w-4 mr-2" />
              Record Transaction
            </Button>
          </div>
        </header>

        {/* Content */}
        <main className="flex-1 overflow-auto p-3 sm:p-4 space-y-4 sm:space-y-5">

          {/* Main Content Tabs */}
          <Tabs defaultValue="transactions" className="space-y-4">
            <TabsList>
              <TabsTrigger value="transactions">Transactions</TabsTrigger>
              <TabsTrigger value="balances">Party Balances</TabsTrigger>
            </TabsList>

            <TabsContent value="transactions" className="space-y-4">
              <Card>
                <CardHeader>
                  <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
                    <CardTitle>Crate Transactions</CardTitle>
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <Select value={selectedPartyType} onValueChange={handlePartyTypeFilterChange}>
                        <SelectTrigger className="w-full sm:w-32" data-testid="select-party-type-filter">
                          <SelectValue placeholder="All Parties" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All Parties</SelectItem>
                          <SelectItem value="retailer">Retailers</SelectItem>
                          <SelectItem value="vendor">Vendors</SelectItem>
                        </SelectContent>
                      </Select>
                      
                      <div className="w-full sm:w-40">
                        <AsyncRetailerSelect
                          value={selectedRetailer === "all" ? "" : selectedRetailer}
                          onChange={(retailerId) => handleRetailerFilterChange(retailerId || "all")}
                          placeholder="All Retailers"
                          className="w-full"
                        />
                      </div>
                      
                      <Select value={selectedTransactionType} onValueChange={handleTransactionTypeFilterChange}>
                        <SelectTrigger className="w-full sm:w-32" data-testid="select-type-filter">
                          <SelectValue placeholder="All Types" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All Types</SelectItem>
                          <SelectItem value="Issued">Issued</SelectItem>
                          <SelectItem value="Returned">Returned</SelectItem>
                        </SelectContent>
                      </Select>

                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  <DataTable
                    data={crateTransactions}
                    columns={transactionColumns}
                    paginationMetadata={paginationMetadata}
                    onPageChange={handlePageChange}
                    onPageSizeChange={handlePageSizeChange}
                    onSearchChange={handleSearchChange}
                    onSortChange={handleSortChange}
                    isLoading={transactionsFetching}
                    enableRowSelection={true}
                    rowKey="id"
                    searchTerm={paginationOptions.search || ""}
                    hasActiveFilters={selectedRetailer !== 'all' || selectedTransactionType !== 'all' || selectedPartyType !== 'all'}
                  />
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="balances" className="space-y-4">
              <Card>
                <CardHeader>
                  <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
                    <CardTitle>Party Crate Balances</CardTitle>
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <Input
                        type="text"
                        placeholder="Search by party name..."
                        value={partyBalancesPaginationOptions.search || ""}
                        onChange={(e) => handleBalanceSearchChange(e.target.value)}
                        className="w-full sm:w-64"
                      />
                      
                      <Select value={selectedBalancePartyType} onValueChange={handleBalancePartyTypeFilterChange}>
                        <SelectTrigger className="w-full sm:w-32">
                          <SelectValue placeholder="All Parties" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All Parties</SelectItem>
                          <SelectItem value="Retailer">Retailers</SelectItem>
                          <SelectItem value="Vendor">Vendors</SelectItem>
                        </SelectContent>
                      </Select>
                      
                      <Select value={selectedBalanceStatus} onValueChange={handleBalanceStatusFilterChange}>
                        <SelectTrigger className="w-full sm:w-40">
                          <SelectValue placeholder="All Statuses" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All Statuses</SelectItem>
                          <SelectItem value="outstanding">Outstanding</SelectItem>
                          <SelectItem value="settled">Settled</SelectItem>
                          <SelectItem value="excess">Excess Return</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  <DataTable
                    data={paginatedBalances}
                    columns={balanceColumns}
                    paginationMetadata={balancesPaginationMetadata}
                    onPageChange={handleBalancePageChange}
                    onPageSizeChange={handleBalancePageSizeChange}
                    onSearchChange={handleBalanceSearchChange}
                    onSortChange={handleBalanceSortChange}
                    isLoading={retailersLoading || vendorsLoading}
                    enableRowSelection={true}
                    rowKey="id"
                    searchTerm={partyBalancesPaginationOptions.search || ""}
                    hasActiveFilters={selectedBalancePartyType !== 'all' || selectedBalanceStatus !== 'all' || !!partyBalancesPaginationOptions.search}
                  />
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </main>
    </div>

    {/* Record Transaction Dialog */}
      <Dialog open={dialogOpen} onOpenChange={handleDialogClose}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingTransaction ? 'Edit' : 'Record'} Crate Transaction</DialogTitle>
          </DialogHeader>
          
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <FormField
                control={form.control}
                name="partyType"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Party Type *</FormLabel>
                    <Select 
                      onValueChange={(value) => {
                        field.onChange(value);
                        // Reset party-specific fields when party type changes
                        form.setValue('retailerId', '');
                        form.setValue('vendorId', '');
                        // Set default transaction type to ISSUED for both party types
                        form.setValue('transactionType', CRATE_TRANSACTION_TYPES.ISSUED);
                      }} 
                      value={field.value}
                    >
                      <FormControl>
                        <SelectTrigger data-testid="select-party-type">
                          <SelectValue placeholder="Select party type" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="retailer">
                          <div className="flex items-center space-x-2">
                            <Users className="h-4 w-4" />
                            <span>Retailer</span>
                          </div>
                        </SelectItem>
                        <SelectItem value="vendor">
                          <div className="flex items-center space-x-2">
                            <Package className="h-4 w-4" />
                            <span>Vendor</span>
                          </div>
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {form.watch('partyType') === 'retailer' && (
                <FormField
                  control={form.control}
                  name="retailerId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Retailer *</FormLabel>
                      <FormControl>
                        <AsyncRetailerSelect
                          value={field.value || ""}
                          onChange={(id) => field.onChange(id || "")}
                          placeholder="Select retailer"
                          error={!!form.formState.errors.retailerId}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}

              {form.watch('partyType') === 'vendor' && (
                <FormField
                  control={form.control}
                  name="vendorId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Vendor *</FormLabel>
                      <FormControl>
                        <AsyncVendorSelect
                          value={field.value || ""}
                          onChange={(id) => field.onChange(id || "")}
                          placeholder="Select vendor"
                          error={!!form.formState.errors.vendorId}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}

              <div className="grid grid-cols-2 gap-3">
                <FormField
                  control={form.control}
                  name="transactionType"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Transaction Type *</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger data-testid="select-transaction-type">
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value={CRATE_TRANSACTION_TYPES.ISSUED}>
                            <div className="flex items-center space-x-2">
                              <ArrowUpCircle className="h-4 w-4 text-primary" />
                              <span>Issued</span>
                            </div>
                          </SelectItem>
                          <SelectItem value={CRATE_TRANSACTION_TYPES.RETURNED}>
                            <div className="flex items-center space-x-2">
                              <ArrowDownCircle className="h-4 w-4 text-success" />
                              <span>Returned</span>
                            </div>
                          </SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="quantity"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Quantity *</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          min="1"
                          {...field}
                          onChange={(e) => field.onChange(parseInt(e.target.value) || 1)}
                          data-testid="input-quantity"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <FormField
                control={form.control}
                name="transactionDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Transaction Date *</FormLabel>
                    <FormControl>
                      <Input type="date" {...field} data-testid="input-transaction-date" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {form.watch('partyType') === 'retailer' && (
                <FormField
                  control={form.control}
                  name="salesInvoiceId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Related Sales Invoice (Optional)</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger data-testid="select-sales-invoice">
                            <SelectValue placeholder="Select sales invoice" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {salesInvoices.map((invoice: any) => (
                            <SelectItem key={invoice.id} value={invoice.id}>
                              {invoice.invoiceNumber} - {getRetailerName(invoice.retailerId)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormItem>
                  )}
                />
              )}

              {form.watch('partyType') === 'vendor' && (
                <FormField
                  control={form.control}
                  name="purchaseInvoiceId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Related Purchase Invoice (Optional)</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger data-testid="select-purchase-invoice">
                            <SelectValue placeholder="Select purchase invoice" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {purchaseInvoices.map((invoice: any) => (
                            <SelectItem key={invoice.id} value={invoice.id}>
                              {invoice.invoiceNumber} - {getVendorName(invoice.vendorId)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormItem>
                  )}
                />
              )}

              <FormField
                control={form.control}
                name="notes"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Notes</FormLabel>
                    <FormControl>
                      <Textarea placeholder="Additional notes..." {...field} data-testid="input-notes" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="flex justify-end space-x-2 pt-4">
                <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} data-testid="button-cancel">
                  Cancel
                </Button>
                <Button 
                  type="submit" 
                  disabled={createTransactionMutation.isPending}
                  data-testid="button-submit"
                >
                  {editingTransaction 
                    ? (updateTransactionMutation.isPending ? "Updating..." : "Update Transaction")
                    : (createTransactionMutation.isPending ? "Recording..." : "Record Transaction")
                  }
                </Button>
              </div>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete Crate Transaction</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Are you sure you want to delete this transaction? This action cannot be undone and will reverse the balance changes.
            </p>
            {transactionToDelete && (
              <div className="p-4 bg-muted rounded-md space-y-2">
                <div className="flex justify-between">
                  <span className="text-sm font-medium">Party:</span>
                  <span className="text-sm">{getPartyName(transactionToDelete)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-sm font-medium">Type:</span>
                  <span className="text-sm">{transactionToDelete.transactionType}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-sm font-medium">Quantity:</span>
                  <span className="text-sm">{transactionToDelete.quantity} crates</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-sm font-medium">Date:</span>
                  <span className="text-sm">{format(new Date(transactionToDelete.transactionDate), "dd/MM/yyyy")}</span>
                </div>
              </div>
            )}
            <div className="flex justify-end space-x-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDeleteDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={confirmDelete}
                disabled={deleteTransactionMutation.isPending}
              >
                {deleteTransactionMutation.isPending ? "Deleting..." : "Delete"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </AppLayout>);}
