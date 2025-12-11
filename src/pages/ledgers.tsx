import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import AppLayout from "@/components/layout/app-layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { authenticatedApiRequest } from "@/lib/auth";
import { SkeletonCard, SkeletonTable } from "@/components/ui/skeleton-loaders";
import type { BankAccountSummary, VendorSummary, RetailerSummary, VendorLedgerEntry } from "../../shared/schema";
import { 
  Download, 
  Book, 
  IndianRupee, 
  CreditCard, 
  Users, 
  Store,
  Package,
  AlertCircle,
  FileText,
  Trash2,
  Edit,
  Info
} from "lucide-react";
import { AsyncVendorSelect } from "@/components/ui/async-vendor-select";
import { AsyncRetailerSelect } from "@/components/ui/async-retailer-select";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { InfoBanner } from "@/components/ui/info-banner";
import { format } from "date-fns";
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
import { PermissionGuard } from "@/components/ui/permission-guard";
import { PERMISSIONS } from "../../shared/permissions";
import { useToast } from "@/hooks/use-toast";
import type { AccountType } from "../../shared/schema";
import ManualBankTransactionForm from "@/components/forms/manual-bank-transaction-form";
import BankTransferForm from "@/components/forms/bank-transfer-form";

/**
 * Helper function to compute remaining credit/overdraft limit for bank accounts.
 * @param accountType - The type of bank account (Savings, Current, CC, or OD)
 * @param usageLimit - The credit/overdraft limit (string or null)
 * @param currentBalance - The current account balance (string)
 * @returns The remaining limit clamped to zero, or null for non-credit accounts
 */
function computeRemainingLimit(
  accountType: AccountType,
  usageLimit: string | null,
  currentBalance: string
): number | null {
  // Only CC and OD accounts have usage limits
  if (accountType !== 'CC' && accountType !== 'OD') {
    return null;
  }

  // Guard against missing usage limit
  if (!usageLimit) {
    return null;
  }

  // Parse values
  const limit = parseFloat(usageLimit);
  const balance = parseFloat(currentBalance);

  // Guard against invalid numbers
  if (isNaN(limit) || isNaN(balance)) {
    return null;
  }

  // Calculate remaining limit
  // Formula: usageLimit + currentBalance
  // This represents total available funds (limit + current balance)
  const rawRemaining = limit + balance;

  // Clamp to zero for better UX (don't show negative remaining limit)
  return Math.max(0, rawRemaining);
}

export default function Ledgers() {
  const [selectedVendor, setSelectedVendor] = useState("all");
  const [selectedRetailer, setSelectedRetailer] = useState("all");
  const [dateFilter, setDateFilter] = useState({
    startDate: format(new Date(new Date().getFullYear(), 0, 1), "yyyy-MM-dd"),
    endDate: format(new Date(), "yyyy-MM-dd")
  });
  const [selectedBankAccount, setSelectedBankAccount] = useState("all");
  const [activeTab, setActiveTab] = useState("cashbook");
  
  // Delete dialog state
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [transactionToDelete, setTransactionToDelete] = useState<{ bankAccountId: string; transactionId: string; referenceId?: string | null; referenceType: string } | null>(null);
  
  // Edit dialog state
  const [editDepositWithdrawalDialogOpen, setEditDepositWithdrawalDialogOpen] = useState(false);
  const [editTransferDialogOpen, setEditTransferDialogOpen] = useState(false);
  const [transactionToEdit, setTransactionToEdit] = useState<any>(null);
  
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Fetch dropdown data needed for filters

  const { data: bankAccounts = [], isLoading: bankAccountsLoading, isError: bankAccountsError, error: bankAccountsErrorMsg } = useQuery({
    queryKey: ["/api/bank-accounts"],
    placeholderData: (prevData) => prevData,
    queryFn: async () => {
      const response = await authenticatedApiRequest("GET", "/api/bank-accounts");
      return response.json();
    },
  });

  // Add new API queries for ledger data
  const { data: kpiData, isLoading: kpiLoading } = useQuery({
    queryKey: ["/api/ledgers/kpi", dateFilter.startDate, dateFilter.endDate],
    placeholderData: (prevData) => prevData,
    queryFn: async () => {
      const params = new URLSearchParams();
      if (dateFilter.startDate) params.append("fromDate", dateFilter.startDate);
      if (dateFilter.endDate) params.append("toDate", dateFilter.endDate);
      const response = await authenticatedApiRequest("GET", `/api/ledgers/kpi?${params.toString()}`);
      return response.json();
    },
  });

  const { data: cashbookData = [], isLoading: cashbookLoading } = useQuery({
    queryKey: ["/api/cashbook", dateFilter.startDate, dateFilter.endDate],
    placeholderData: (prevData) => prevData,
    queryFn: async () => {
      const params = new URLSearchParams();
      if (dateFilter.startDate) params.append("fromDate", dateFilter.startDate);
      if (dateFilter.endDate) params.append("toDate", dateFilter.endDate);
      const response = await authenticatedApiRequest("GET", `/api/cashbook?${params.toString()}`);
      return response.json();
    },
  });

  const { data: bankbookData = [], isLoading: bankbookLoading, isError: bankbookError } = useQuery({
    queryKey: ["/api/bankbook", selectedBankAccount, dateFilter.startDate, dateFilter.endDate],
    placeholderData: (prevData) => prevData,
    queryFn: async () => {
      const params = new URLSearchParams();
      if (selectedBankAccount !== "all") {
        params.append("bankAccountId", selectedBankAccount);
      }
      if (dateFilter.startDate) params.append("fromDate", dateFilter.startDate);
      if (dateFilter.endDate) params.append("toDate", dateFilter.endDate);
      const response = await authenticatedApiRequest("GET", `/api/bankbook?${params.toString()}`);
      if (!response.ok) {
        throw new Error(`Bankbook API error: ${response.status} - ${response.statusText}`);
      }
      return response.json();
    },
  });

  // Vendor Summary Query (when "All Vendors" selected)
  const { data: vendorSummaryData = [], isLoading: vendorSummaryLoading, isError: vendorSummaryError, error: vendorSummaryErrorMsg, refetch: refetchVendorSummary } = useQuery<VendorSummary[]>({
    queryKey: ["/api/ledger/vendor/summary", dateFilter.startDate, dateFilter.endDate],
    placeholderData: (prevData) => prevData,
    enabled: selectedVendor === "all",
    queryFn: async () => {
      const params = new URLSearchParams();
      if (dateFilter.startDate) params.append("fromDate", dateFilter.startDate);
      if (dateFilter.endDate) params.append("toDate", dateFilter.endDate);
      const response = await authenticatedApiRequest("GET", `/api/ledger/vendor?${params.toString()}`);
      if (!response.ok) {
        throw new Error(`Vendor summary API error: ${response.status} - ${response.statusText}`);
      }
      return response.json() as Promise<VendorSummary[]>;
    },
  });

  // Vendor Ledger Detail Query (when specific vendor selected)
  const { data: vendorLedgerData = [], isLoading: vendorLedgerLoading, isError: vendorLedgerError, error: vendorLedgerErrorMsg, refetch: refetchVendorLedger } = useQuery<VendorLedgerEntry[]>({
    queryKey: ["/api/ledger/vendor/detail", selectedVendor, dateFilter.startDate, dateFilter.endDate],
    placeholderData: (prevData) => prevData,
    enabled: selectedVendor !== "all" && !!selectedVendor,
    queryFn: async () => {
      const params = new URLSearchParams();
      params.append("vendorId", selectedVendor);
      if (dateFilter.startDate) params.append("fromDate", dateFilter.startDate);
      if (dateFilter.endDate) params.append("toDate", dateFilter.endDate);
      const response = await authenticatedApiRequest("GET", `/api/ledger/vendor?${params.toString()}`);
      if (!response.ok) {
        throw new Error(`Vendor ledger API error: ${response.status} - ${response.statusText}`);
      }
      return response.json();
    },
  });

  // Retailer Summary Query (when "All Retailers" selected)
  const { data: retailerSummaryData = [], isLoading: retailerSummaryLoading } = useQuery<RetailerSummary[]>({
    queryKey: ["/api/ledgers/retailer/summary", dateFilter.startDate, dateFilter.endDate],
    placeholderData: (prevData) => prevData,
    enabled: selectedRetailer === "all",
    queryFn: async () => {
      const params = new URLSearchParams();
      if (dateFilter.startDate) params.append("fromDate", dateFilter.startDate);
      if (dateFilter.endDate) params.append("toDate", dateFilter.endDate);
      const response = await authenticatedApiRequest("GET", `/api/ledgers/retailer?${params.toString()}`);
      if (!response.ok) {
        throw new Error(`Retailer summary API error: ${response.status} - ${response.statusText}`);
      }
      return response.json() as Promise<RetailerSummary[]>;
    },
  });

  // Retailer Ledger Detail Query (when specific retailer selected)
  const { data: retailerLedgerData = [], isLoading: retailerLedgerLoading } = useQuery({
    queryKey: ["/api/ledgers/retailer/detail", selectedRetailer, dateFilter.startDate, dateFilter.endDate],
    placeholderData: (prevData) => prevData,
    enabled: selectedRetailer !== "all",
    queryFn: async () => {
      const params = new URLSearchParams();
      params.append("retailerId", selectedRetailer);
      if (dateFilter.startDate) params.append("fromDate", dateFilter.startDate);
      if (dateFilter.endDate) params.append("toDate", dateFilter.endDate);
      const response = await authenticatedApiRequest("GET", `/api/ledgers/retailer?${params.toString()}`);
      if (!response.ok) {
        throw new Error(`Retailer ledger API error: ${response.status} - ${response.statusText}`);
      }
      return response.json();
    },
  });

  const { data: udhaarBookData = [], isLoading: udhaarBookLoading } = useQuery({
    queryKey: ["/api/ledgers/udhaar", dateFilter.startDate, dateFilter.endDate],
    placeholderData: (prevData) => prevData,
    queryFn: async () => {
      const params = new URLSearchParams();
      if (dateFilter.startDate) params.append("fromDate", dateFilter.startDate);
      if (dateFilter.endDate) params.append("toDate", dateFilter.endDate);
      const res = await authenticatedApiRequest("GET", `/api/ledgers/udhaar?${params.toString()}`);
      return res.json();
    },
  });

  // Delete mutation
  const deleteTransactionMutation = useMutation({
    mutationFn: async ({ 
      bankAccountId, 
      transactionId, 
      referenceId, 
      referenceType 
    }: { 
      bankAccountId: string; 
      transactionId: string; 
      referenceId?: string | null; 
      referenceType: string;
    }) => {
      // If it's a bank transfer, use the transfer deletion endpoint
      if ((referenceType === 'Bank Transfer Out' || referenceType === 'Bank Transfer In') && referenceId) {
        const response = await authenticatedApiRequest(
          "DELETE",
          `/api/bank-accounts/transfers/${referenceId}`
        );
        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          throw new Error(errorData.error || "Failed to delete transfer");
        }
        return response.json().catch(() => null);
      }
      
      // Otherwise, use the regular transaction deletion endpoint
      const response = await authenticatedApiRequest(
        "DELETE",
        `/api/bank-accounts/${bankAccountId}/transactions/${transactionId}`
      );
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || "Failed to delete transaction");
      }
      if (response.status === 204) return null;
      return response.json().catch(() => null);
    },
    onSuccess: () => {
      // Invalidate relevant queries to refresh data
      queryClient.invalidateQueries({ queryKey: ["/api/bankbook"] });
      queryClient.invalidateQueries({ queryKey: ["/api/cashbook"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ledgers/kpi"] });
      queryClient.invalidateQueries({ queryKey: ["/api/bank-accounts"] });
      
      toast({
        title: "Success",
        description: "Transaction deleted successfully",
      });
      
      setDeleteDialogOpen(false);
      setTransactionToDelete(null);
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message || "Failed to delete transaction",
        variant: "destructive",
      });
    },
  });

  const isInitialLoading = (bankAccountsLoading && bankAccounts.length === 0) || 
    (kpiLoading && !kpiData) ||
    (activeTab === "cashbook" && cashbookLoading && cashbookData.length === 0) ||
    (activeTab === "bankbook" && bankbookLoading && bankbookData.length === 0) ||
    (activeTab === "vapari-book" && vendorLedgerLoading && vendorLedgerData.length === 0) ||
    (activeTab === "retailer-ledger" && retailerLedgerLoading && retailerLedgerData.length === 0) ||
    (activeTab === "udhaar-book" && udhaarBookLoading && udhaarBookData.length === 0);
  const hasError = bankAccountsError;
  const errorMessage = bankAccountsErrorMsg;

  // Helper functions for delete functionality
  const handleDeleteTransaction = (
    bankAccountId: string, 
    transactionId: string, 
    referenceId: string | null, 
    referenceType: string
  ) => {
    setTransactionToDelete({ bankAccountId, transactionId, referenceId, referenceType });
    setDeleteDialogOpen(true);
  };
  
  // Helper functions for edit functionality
  const handleEditTransaction = (entry: any, bankAccountId: string) => {
    // For transfers
    if (entry.referenceType === 'Bank Transfer Out' || entry.referenceType === 'Bank Transfer In') {
      // Backend now provides both account IDs directly
      setTransactionToEdit({
        id: entry.referenceId,
        sourceAccountId: entry.sourceAccountId,
        destinationAccountId: entry.destinationAccountId,
        amount: entry.debit > 0 ? String(entry.debit) : String(entry.credit),
        date: entry.date,
      });
      setEditTransferDialogOpen(true);
    } else {
      // For deposits/withdrawals
      const transactionType = entry.referenceType === 'Bank Deposit' ? 'deposit' : 'withdrawal';
      const source = entry.referenceType === 'Bank Deposit' 
        ? (entry.description?.includes('CASH') ? 'cash' : 'external')
        : undefined;
      const destination = entry.referenceType === 'Bank Withdrawal'
        ? (entry.description?.includes('CASH') ? 'cash' : 'external')
        : undefined;
      
      setTransactionToEdit({
        id: entry.id,
        transactionType,
        bankAccountId,
        amount: entry.credit > 0 ? String(entry.credit) : String(entry.debit),
        date: entry.date,
        source,
        destination,
      });
      setEditDepositWithdrawalDialogOpen(true);
    }
  };

  const confirmDeleteTransaction = () => {
    if (transactionToDelete) {
      deleteTransactionMutation.mutate(transactionToDelete);
    }
  };

  const cancelDeleteTransaction = () => {
    setDeleteDialogOpen(false);
    setTransactionToDelete(null);
  };

  // Helper function to check if a transaction is manually created (can be deleted)
  const isManualTransaction = (t: any) =>
    !t.isBalanceEntry &&
    (
      // Manual deposits/withdrawals (no referenceId)
      ((t.referenceType === 'Bank Deposit' || t.referenceType === 'Bank Withdrawal') && t.referenceId == null) ||
      // Bank transfers (have referenceId linking both entries)
      ((t.referenceType === 'Bank Transfer Out' || t.referenceType === 'Bank Transfer In') && t.referenceId != null)
    );

  // Memoized period totals for vendor ledger
  const vendorTotalPurchases = useMemo(() => {
    return vendorLedgerData
      .filter((e: VendorLedgerEntry) => e.referenceType === 'Purchase Invoice' && !e.isPeriodBoundary && !e.isDayBoundary)
      .reduce((sum: number, e: VendorLedgerEntry) => sum + e.credit, 0);
  }, [vendorLedgerData]);

  const vendorTotalPayments = useMemo(() => {
    return vendorLedgerData
      .filter((e: VendorLedgerEntry) => e.referenceType === 'Vendor Payment' && !e.isPeriodBoundary && !e.isDayBoundary)
      .reduce((sum: number, e: VendorLedgerEntry) => sum + e.debit, 0);
  }, [vendorLedgerData]);

  // Memoized period totals for retailer ledger
  const retailerTotalInvoices = useMemo(() => {
    return retailerLedgerData
      .filter((e: any) => e.referenceType === 'Sales Invoice' && !e.isPeriodBoundary && !e.isDayBoundary)
      .reduce((sum: number, e: any) => sum + e.debit, 0);
  }, [retailerLedgerData]);

  const retailerTotalPayments = useMemo(() => {
    return retailerLedgerData
      .filter((e: any) => e.referenceType === 'Sales Payment' && !e.isPeriodBoundary && !e.isDayBoundary)
      .reduce((sum: number, e: any) => sum + e.credit, 0);
  }, [retailerLedgerData]);

  if (isInitialLoading) {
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
            <SkeletonTable rows={8} columns={5} showHeader={true} />
          </div>
        </div>
      </AppLayout>
    );
  }

  if (hasError) {
    return (
      <AppLayout>
        <div className="flex-1 flex flex-col items-center justify-center p-3 sm:p-4 lg:p-5">
          <div className="text-center space-y-4">
            <h2 className="text-2xl font-semibold text-red-600">Error Loading Ledger Data</h2>
            <p className="text-gray-600 max-w-md">
              {errorMessage instanceof Error ? errorMessage.message : "Failed to load ledger data. Please try again."}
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

  const formatCurrency = (amount: string | number | undefined | null) => {
    if (amount === undefined || amount === null || amount === '') {
      return '₹0';
    }
    return `₹${parseFloat(amount.toString()).toLocaleString('en-IN')}`;
  };

  return (
    <AppLayout>

      <div className="flex-1 flex flex-col">
        {/* Header */}
        <header className="bg-card border-b border-border px-4 sm:px-4 py-2">
          <div className="flex flex-col gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-xl sm:text-2xl font-semibold text-foreground">Business Ledgers</h2>
                <p className="text-xs sm:text-sm text-muted-foreground">
                  Complete ledger management system for APMC operations
                </p>
              </div>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <Input
                type="date"
                value={dateFilter.startDate}
                onChange={(e) => setDateFilter(prev => ({ ...prev, startDate: e.target.value }))}
                className="w-full sm:w-40"
                data-testid="input-start-date"
              />
              <span className="text-muted-foreground hidden sm:inline">to</span>
              <Input
                type="date"
                value={dateFilter.endDate}
                onChange={(e) => setDateFilter(prev => ({ ...prev, endDate: e.target.value }))}
                className="w-full sm:w-40"
                data-testid="input-end-date"
              />
            </div>
          </div>
        </header>

        {/* Content */}
        <main className="flex-1 overflow-auto p-3 sm:p-4">
          {/* KPI Cards */}
          {kpiData && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4 mb-6">
              <Card>
                <CardContent className="p-3 sm:p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-muted-foreground">Cash Balance</p>
                      <p className="text-2xl font-semibold text-foreground">
                        {formatCurrency(kpiData.cashBalance)}
                      </p>
                      <p className="text-xs sm:text-sm mt-1 text-muted-foreground">Period closing balance</p>
                    </div>
                    <div className="w-10 h-10 sm:w-12 sm:h-12 bg-green-100 rounded-lg flex items-center justify-center">
                      <IndianRupee className="text-base sm:text-lg text-green-600" />
                    </div>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3 sm:p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-muted-foreground">Total Bank Balance</p>
                      <p className="text-2xl font-semibold text-foreground">
                        {formatCurrency(kpiData.totalBankBalance)}
                      </p>
                      <p className="text-xs sm:text-sm mt-1 text-muted-foreground">Period closing balance</p>
                    </div>
                    <div className="w-10 h-10 sm:w-12 sm:h-12 bg-blue-100 rounded-lg flex items-center justify-center">
                      <CreditCard className="text-base sm:text-lg text-blue-600" />
                    </div>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3 sm:p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-muted-foreground">Total Funds</p>
                      <p className="text-2xl font-semibold text-foreground">
                        {formatCurrency(
                          (parseFloat(kpiData.cashBalance || "0") + 
                           parseFloat(kpiData.totalBankBalance || "0")).toFixed(2)
                        )}
                      </p>
                      <p className="text-xs sm:text-sm mt-1 text-muted-foreground">Period closing balances (Cash + Bank)</p>
                    </div>
                    <div className="w-10 h-10 sm:w-12 sm:h-12 bg-purple-100 rounded-lg flex items-center justify-center">
                      <Book className="text-base sm:text-lg text-purple-600" />
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
            <TabsList className="grid w-full grid-cols-5">
              <TabsTrigger value="cashbook" data-testid="tab-cashbook">Cashbook</TabsTrigger>
              <TabsTrigger value="bankbook" data-testid="tab-bankbook">Bankbook</TabsTrigger>
              <TabsTrigger value="vapari-book" data-testid="tab-vapari-book">Vapari Book</TabsTrigger>
              <TabsTrigger value="retailer-ledger" data-testid="tab-retailer-ledger">Retailer Ledger</TabsTrigger>
              <TabsTrigger value="udhaar-book" data-testid="tab-udhaar-book">Udhaar Book</TabsTrigger>
            </TabsList>


            {/* Cashbook - Cash Only */}
            <TabsContent value="cashbook">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center space-x-2">
                    <IndianRupee className="h-5 w-5" />
                    <span>Cashbook - Cash Transactions Only</span>
                  </CardTitle>
                  <InfoBanner message='In this ledger, <span class="font-semibold text-green-700">Credit (Money In)</span> is shown in green and <span class="font-semibold text-red-700">Debit (Money Out)</span> is shown in red.' />
                </CardHeader>
                <CardContent>
                  <TooltipProvider>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Date</TableHead>
                          <TableHead>Description</TableHead>
                          <TableHead>
                            <Tooltip>
                              <TooltipTrigger className="flex items-center gap-1 cursor-help">
                                Debit (Money Out)
                                <Info className="h-3 w-3" />
                              </TooltipTrigger>
                              <TooltipContent>
                                <p>Cash payments made, expenses paid, or money transferred out</p>
                              </TooltipContent>
                            </Tooltip>
                          </TableHead>
                          <TableHead>
                            <Tooltip>
                              <TooltipTrigger className="flex items-center gap-1 cursor-help">
                                Credit (Money In)
                                <Info className="h-3 w-3" />
                              </TooltipTrigger>
                              <TooltipContent>
                                <p>Cash received from sales, payments collected, or money transferred in</p>
                              </TooltipContent>
                            </Tooltip>
                          </TableHead>
                          <TableHead>Balance</TableHead>
                        </TableRow>
                      </TableHeader>
                    <TableBody>
                      {cashbookLoading && cashbookData.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">
                            Loading transactions...
                          </TableCell>
                        </TableRow>
                      ) : (
                        <>
                          {cashbookData.map((entry: any, index: number) => (
                            <TableRow 
                              key={index} 
                              className={entry.isBalanceEntry ? "bg-muted/50 font-medium" : ""}
                            >
                              <TableCell>{format(new Date(entry.date), "dd/MM/yyyy")}</TableCell>
                              <TableCell>{entry.description}</TableCell>
                              <TableCell className="text-red-600">
                                {entry.debit > 0 ? formatCurrency(entry.debit) : "-"}
                              </TableCell>
                              <TableCell className="text-green-600">
                                {entry.credit > 0 ? formatCurrency(entry.credit) : "-"}
                              </TableCell>
                              <TableCell className={entry.balance >= 0 ? "text-green-600 font-medium" : "text-red-600 font-medium"}>
                                {formatCurrency(entry.balance)}
                              </TableCell>
                            </TableRow>
                          ))}
                          {cashbookData.length === 0 && (
                            <TableRow>
                              <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">
                                No transactions found for the selected period
                              </TableCell>
                            </TableRow>
                          )}
                        </>
                      )}
                    </TableBody>
                  </Table>
                  </TooltipProvider>
                </CardContent>
              </Card>
            </TabsContent>

            {/* Bankbook - Bank/UPI/Cheque Transactions */}
            <TabsContent value="bankbook">
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="flex items-center space-x-2">
                      <CreditCard className="h-5 w-5" />
                      <span>Bankbook - Bank/UPI/Cheque Transactions</span>
                    </CardTitle>
                    <Select value={selectedBankAccount} onValueChange={setSelectedBankAccount}>
                      <SelectTrigger className="w-64" data-testid="select-bank-account">
                        <SelectValue placeholder="Select bank account" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Bank Accounts</SelectItem>
                        {(bankAccounts && Array.isArray(bankAccounts) ? bankAccounts : []).map((account: any) => (
                          <SelectItem key={account.id} value={account.id}>
                            {account.bankName} - {account.accountNumber}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <InfoBanner message='In this ledger, <span class="font-semibold text-green-700">Credit (Money In)</span> is shown in green and <span class="font-semibold text-red-700">Debit (Money Out)</span> is shown in red.' />
                </CardHeader>
                <CardContent>
                  {selectedBankAccount === "all" ? (
                    // Summary view for all bank accounts
                    bankbookError ? (
                      <div className="text-center py-8 text-red-600">
                        <AlertCircle className="mx-auto h-8 w-8 mb-2" />
                        <p className="font-medium">Error loading bank accounts summary</p>
                        <p className="text-sm text-muted-foreground mt-1">
                          Please try again later
                        </p>
                      </div>
                    ) : (
                      <>
                        <div className="text-sm text-muted-foreground mb-4">
                          Summary of all bank accounts for the selected period
                        </div>
                        <TooltipProvider>
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>Bank Name</TableHead>
                                <TableHead>Account Number</TableHead>
                                <TableHead>Account Holder</TableHead>
                                <TableHead className="hidden lg:table-cell">Account Type</TableHead>
                                <TableHead className="text-right">
                                  <Tooltip>
                                    <TooltipTrigger className="flex items-center gap-1 cursor-help ml-auto">
                                      Total Debits (Money Out)
                                      <Info className="h-3 w-3" />
                                    </TooltipTrigger>
                                    <TooltipContent>
                                      <p>Total amount of withdrawals, payments, and transfers out from this account</p>
                                    </TooltipContent>
                                  </Tooltip>
                                </TableHead>
                                <TableHead className="text-right">
                                  <Tooltip>
                                    <TooltipTrigger className="flex items-center gap-1 cursor-help ml-auto">
                                      Total Credits (Money In)
                                      <Info className="h-3 w-3" />
                                    </TooltipTrigger>
                                    <TooltipContent>
                                      <p>Total amount of deposits, receipts, and transfers into this account</p>
                                    </TooltipContent>
                                  </Tooltip>
                                </TableHead>
                                <TableHead className="text-right">Current Balance</TableHead>
                                <TableHead className="text-right hidden xl:table-cell">
                                  <Tooltip>
                                    <TooltipTrigger className="flex items-center gap-1 cursor-help ml-auto">
                                      Remaining Limit
                                      <Info className="h-3 w-3" />
                                    </TooltipTrigger>
                                    <TooltipContent>
                                      <p>Available credit/overdraft limit for CC and OD accounts</p>
                                    </TooltipContent>
                                  </Tooltip>
                                </TableHead>
                                <TableHead className="text-center">Transactions</TableHead>
                              </TableRow>
                          </TableHeader>
                          <TableBody>
                            {bankbookLoading && bankbookData.length === 0 ? (
                              <TableRow>
                                <TableCell colSpan={9} className="text-center py-8 text-muted-foreground">
                                  Loading bank accounts summary...
                                </TableCell>
                              </TableRow>
                            ) : (
                              <>
                                {(bankbookData as BankAccountSummary[]).map((summary) => {
                                  // Use helper function to calculate remaining limit
                                  const remainingLimit = computeRemainingLimit(
                                    summary.accountType,
                                    summary.usageLimit,
                                    summary.currentBalance
                                  );
                                  
                                  // Determine color class for remaining limit
                                  const remainingClass = remainingLimit !== null && remainingLimit > 0
                                    ? "text-green-600"
                                    : "text-red-600";

                                  return (
                                  <TableRow key={summary.bankAccountId}>
                                    <TableCell className="font-medium">{summary.bankName}</TableCell>
                                    <TableCell>{summary.accountNumber}</TableCell>
                                    <TableCell>{summary.accountHolderName}</TableCell>
                                    <TableCell className="hidden lg:table-cell">
                                      <Badge variant={
                                        summary.accountType === 'CC' || summary.accountType === 'OD' 
                                          ? "destructive" 
                                          : "secondary"
                                      }>
                                        {summary.accountType}
                                      </Badge>
                                    </TableCell>
                                    <TableCell className="text-right text-red-600">
                                      {summary.totalDebits > 0 ? formatCurrency(summary.totalDebits) : "-"}
                                    </TableCell>
                                    <TableCell className="text-right text-green-600">
                                      {summary.totalCredits > 0 ? formatCurrency(summary.totalCredits) : "-"}
                                    </TableCell>
                                    <TableCell className={`text-right font-medium ${
                                      parseFloat(summary.currentBalance) >= 0 ? "text-green-600" : "text-red-600"
                                    }`}>
                                      {formatCurrency(summary.currentBalance)}
                                    </TableCell>
                                    <TableCell className={`text-right ${remainingClass} hidden xl:table-cell`}>
                                      {remainingLimit !== null
                                        ? formatCurrency(remainingLimit.toFixed(2))
                                        : <span className="text-muted-foreground">-</span>
                                      }
                                    </TableCell>
                                    <TableCell className="text-center">
                                      <Badge variant="secondary">{summary.transactionCount}</Badge>
                                    </TableCell>
                                  </TableRow>
                                  );
                                })}
                                {bankbookData.length === 0 && (
                                  <TableRow>
                                    <TableCell colSpan={9} className="text-center py-8 text-muted-foreground">
                                      No bank accounts found
                                    </TableCell>
                                  </TableRow>
                                )}
                              </>
                            )}
                          </TableBody>
                        </Table>
                        </TooltipProvider>
                      </>
                    )
                  ) : bankbookError ? (
                    <div className="text-center py-8 text-red-600">
                      <AlertCircle className="mx-auto h-8 w-8 mb-2" />
                      <p className="font-medium">Error loading bank transactions</p>
                      <p className="text-sm text-muted-foreground mt-1">
                        Please check the bank account selection or try again later
                      </p>
                    </div>
                  ) : (
                    <TooltipProvider>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Date</TableHead>
                            <TableHead>Description</TableHead>
                            <TableHead>
                              <Tooltip>
                                <TooltipTrigger className="flex items-center gap-1 cursor-help">
                                  Debit (Money Out)
                                  <Info className="h-3 w-3" />
                                </TooltipTrigger>
                                <TooltipContent>
                                  <p>Withdrawals, vendor payments, expenses, and transfers out</p>
                                </TooltipContent>
                              </Tooltip>
                            </TableHead>
                            <TableHead>
                              <Tooltip>
                                <TooltipTrigger className="flex items-center gap-1 cursor-help">
                                  Credit (Money In)
                                  <Info className="h-3 w-3" />
                                </TooltipTrigger>
                                <TooltipContent>
                                  <p>Deposits, customer payments, receipts, and transfers in</p>
                                </TooltipContent>
                              </Tooltip>
                            </TableHead>
                            <TableHead>Balance</TableHead>
                            <TableHead>Actions</TableHead>
                          </TableRow>
                        </TableHeader>
                      <TableBody>
                        {bankbookLoading && bankbookData.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                              Loading transactions...
                            </TableCell>
                          </TableRow>
                        ) : (
                          <>
                            {bankbookData.map((entry: any, index: number) => (
                              <TableRow 
                                key={index} 
                                className={entry.isBalanceEntry ? "bg-muted/50 font-medium" : ""}
                              >
                                <TableCell>
                                  {entry.date ? format(new Date(entry.date), "dd/MM/yyyy") : "-"}
                                </TableCell>
                                <TableCell>{entry.description}</TableCell>
                                <TableCell className="text-red-600">
                                  {entry.debit > 0 ? formatCurrency(entry.debit) : "-"}
                                </TableCell>
                                <TableCell className="text-green-600">
                                  {entry.credit > 0 ? formatCurrency(entry.credit) : "-"}
                                </TableCell>
                                <TableCell className={entry.balance >= 0 ? "text-green-600 font-medium" : "text-red-600 font-medium"}>
                                  {formatCurrency(entry.balance)}
                                </TableCell>
                                <TableCell>
                                  {isManualTransaction(entry) && entry.id && selectedBankAccount !== "all" ? (
                                    <div className="flex items-center gap-1">
                                      <PermissionGuard permission={PERMISSIONS.UPDATE_PAYMENTS}>
                                        <Button
                                          variant="ghost"
                                          size="sm"
                                          onClick={() => handleEditTransaction(entry, selectedBankAccount)}
                                          className="h-8 w-8 p-0 hover:bg-primary/10"
                                          title="Edit transaction"
                                        >
                                          <Edit className="h-4 w-4" />
                                        </Button>
                                      </PermissionGuard>
                                      <PermissionGuard permission={PERMISSIONS.DELETE_PAYMENTS}>
                                        <Button
                                          variant="ghost"
                                          size="sm"
                                          onClick={() => handleDeleteTransaction(
                                            selectedBankAccount, 
                                            entry.id, 
                                            entry.referenceId, 
                                            entry.referenceType
                                          )}
                                          disabled={deleteTransactionMutation.isPending}
                                          className="h-8 w-8 p-0 text-destructive hover:text-destructive hover:bg-destructive/10"
                                          title="Delete transaction"
                                        >
                                          <Trash2 className="h-4 w-4" />
                                        </Button>
                                      </PermissionGuard>
                                    </div>
                                  ) : (
                                    <span className="text-muted-foreground text-xs">-</span>
                                  )}
                                </TableCell>
                              </TableRow>
                            ))}
                            {bankbookData.length === 0 && (
                              <TableRow>
                                <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                                  No bank transactions found for the selected period and account
                                </TableCell>
                              </TableRow>
                            )}
                          </>
                        )}
                      </TableBody>
                    </Table>
                    </TooltipProvider>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* 2. Vapari Book (Vendor Ledger) */}
            <TabsContent value="vapari-book">
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="flex items-center space-x-2">
                      <Users className="h-5 w-5" />
                      <span>Vapari Book - Vendor Ledger</span>
                    </CardTitle>
                    <div className="w-64">
                      <AsyncVendorSelect
                        value={selectedVendor === "all" ? "" : selectedVendor}
                        onChange={(vendorId) => setSelectedVendor(vendorId || "all")}
                        placeholder="Select vendor"
                        className="w-full"
                      />
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  {vendorLedgerError && selectedVendor !== "all" && (
                    <div className="mb-4 p-4 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2">
                      <AlertCircle className="h-5 w-5 text-red-600 mt-0.5" />
                      <div className="flex-1">
                        <p className="font-semibold text-red-600">Failed to load vendor ledger</p>
                        <p className="text-sm text-red-600 mt-1">
                          {vendorLedgerErrorMsg?.message || "Unknown error"}
                        </p>
                        <Button 
                          variant="outline" 
                          size="sm" 
                          onClick={() => refetchVendorLedger()}
                          className="mt-2"
                        >
                          Retry
                        </Button>
                      </div>
                    </div>
                  )}
                  {selectedVendor === "all" ? (
                    // Summary view for all vendors
                    <>
                      <div className="text-sm text-muted-foreground mb-4">
                        Summary of all vendor balances
                      </div>
                      {vendorSummaryError && selectedVendor === "all" && (
                        <div className="mb-4 p-4 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2">
                          <AlertCircle className="h-5 w-5 text-red-600 mt-0.5" />
                          <div className="flex-1">
                            <p className="font-semibold text-red-600">Failed to load vendor summary</p>
                            <p className="text-sm text-red-600 mt-1">
                              {vendorSummaryErrorMsg?.message || "Unknown error"}
                            </p>
                            <Button 
                              variant="outline" 
                              size="sm" 
                              onClick={() => refetchVendorSummary()}
                              className="mt-2"
                            >
                              Retry
                            </Button>
                          </div>
                        </div>
                      )}
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Vendor Name</TableHead>
                            <TableHead className="hidden md:table-cell">Phone</TableHead>
                            <TableHead className="text-right">Total Invoices</TableHead>
                            <TableHead className="text-right">Total Payments</TableHead>
                            <TableHead className="text-right">Current Balance</TableHead>
                            <TableHead className="text-center">Invoices</TableHead>
                            <TableHead className="hidden lg:table-cell">Last Invoice</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {vendorSummaryLoading && vendorSummaryData.length === 0 ? (
                            <TableRow>
                              <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                                Loading vendors summary...
                              </TableCell>
                            </TableRow>
                          ) : (
                            <>
                              {vendorSummaryData.map((summary) => (
                                <TableRow key={summary.vendorId}>
                                  <TableCell className="font-medium">{summary.vendorName}</TableCell>
                                  <TableCell className="hidden md:table-cell">{summary.phone || "-"}</TableCell>
                                  <TableCell className="text-right text-red-600">
                                    {summary.totalInvoices > 0 ? formatCurrency(summary.totalInvoices) : "-"}
                                  </TableCell>
                                  <TableCell className="text-right text-green-600">
                                    {summary.totalPayments > 0 ? formatCurrency(summary.totalPayments) : "-"}
                                  </TableCell>
                                  <TableCell className={`text-right font-medium ${
                                    parseFloat(summary.currentBalance) > 0 ? "text-red-600" : "text-green-600"
                                  }`}>
                                    {formatCurrency(summary.currentBalance)}
                                  </TableCell>
                                  <TableCell className="text-center">
                                    <Badge variant="outline">{summary.invoiceCount}</Badge>
                                  </TableCell>
                                  <TableCell className="hidden lg:table-cell">
                                    {summary.lastInvoiceDate ? format(new Date(summary.lastInvoiceDate), "dd/MM/yyyy") : "-"}
                                  </TableCell>
                                </TableRow>
                              ))}
                              {vendorSummaryData.length === 0 && (
                                <TableRow>
                                  <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                                    No vendors found
                                  </TableCell>
                                </TableRow>
                              )}
                            </>
                          )}
                        </TableBody>
                      </Table>
                    </>
                  ) : (
                    // Transaction view for specific vendor
                    <>
                      {vendorLedgerData.length > 0 && (
                        <div className="mb-4 p-4 bg-blue-50 rounded-lg">
                          <h3 className="font-semibold mb-2">Period Summary</h3>
                          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                            <div>
                              <p className="text-sm text-muted-foreground">Opening Balance</p>
                              <p className="text-lg font-semibold">
                                {formatCurrency(vendorLedgerData.find((e: VendorLedgerEntry) => e.boundaryType === 'period-opening')?.balance || 0)}
                              </p>
                            </div>
                            <div>
                              <p className="text-sm text-muted-foreground">Total Purchases</p>
                              <p className="text-lg font-semibold text-red-600">
                                {formatCurrency(vendorTotalPurchases)}
                              </p>
                            </div>
                            <div>
                              <p className="text-sm text-muted-foreground">Total Payments</p>
                              <p className="text-lg font-semibold text-green-600">
                                {formatCurrency(vendorTotalPayments)}
                              </p>
                            </div>
                            <div>
                              <p className="text-sm text-muted-foreground">Closing Balance</p>
                              <p className="text-lg font-semibold">
                                {formatCurrency(vendorLedgerData.find((e: VendorLedgerEntry) => e.boundaryType === 'period-closing')?.balance || 0)}
                              </p>
                            </div>
                          </div>
                        </div>
                      )}
                      <div className="text-sm text-muted-foreground mb-4">
                        Detailed transaction history
                      </div>
                      <TooltipProvider>
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Date</TableHead>
                              <TableHead>Description</TableHead>
                              <TableHead>
                                <Tooltip>
                                  <TooltipTrigger className="flex items-center gap-1 cursor-help">
                                    Debit
                                    <Info className="h-3 w-3" />
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    <p>Payments made to vendor (reduces our liability)</p>
                                  </TooltipContent>
                                </Tooltip>
                              </TableHead>
                              <TableHead>
                                <Tooltip>
                                  <TooltipTrigger className="flex items-center gap-1 cursor-help">
                                    Credit
                                    <Info className="h-3 w-3" />
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    <p>Purchases from vendor (goods received)</p>
                                  </TooltipContent>
                                </Tooltip>
                              </TableHead>
                              <TableHead>Balance</TableHead>
                            </TableRow>
                          </TableHeader>
                        <TableBody>
                          {vendorLedgerLoading && vendorLedgerData.length === 0 ? (
                            <TableRow>
                              <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">
                                Loading transactions...
                              </TableCell>
                            </TableRow>
                          ) : (
                            <>
                              {vendorLedgerData.map((entry: VendorLedgerEntry, index: number) => {
                                const isPeriodBoundary = entry.isPeriodBoundary || false;
                                const isDayBoundary = entry.isDayBoundary || false;
                                const isRegularTransaction = !isPeriodBoundary && !isDayBoundary;

                                return (
                                  <TableRow 
                                    key={index}
                                    className={
                                      isPeriodBoundary 
                                        ? 'bg-blue-50 font-bold border-t-2 border-b-2 border-blue-200' 
                                        : isDayBoundary 
                                        ? 'bg-gray-50 font-semibold border-t border-b border-gray-200' 
                                        : 'hover:bg-gray-50'
                                    }
                                  >
                                    <TableCell>
                                      {entry.date ? format(new Date(entry.date), "dd/MM/yyyy") : "-"}
                                    </TableCell>
                                    <TableCell>
                                      {entry.description}
                                    </TableCell>
                                    <TableCell className="text-green-600">{entry.debit > 0 ? formatCurrency(entry.debit) : "-"}</TableCell>
                                    <TableCell className="text-red-600">
                                      {entry.credit > 0 ? formatCurrency(entry.credit) : "-"}
                                    </TableCell>
                                    <TableCell className={`${entry.balance > 0 ? "text-red-600" : "text-green-600"} ${isPeriodBoundary ? "font-bold text-lg" : isDayBoundary ? "font-semibold" : "font-medium"}`}>
                                      {formatCurrency(entry.balance)}
                                    </TableCell>
                                  </TableRow>
                                );
                              })}
                              {vendorLedgerData.length === 0 && (
                                <TableRow>
                                  <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">
                                    No transactions found for this vendor in the selected period
                                  </TableCell>
                                </TableRow>
                              )}
                            </>
                          )}
                        </TableBody>
                      </Table>
                      </TooltipProvider>
                    </>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* 3. Retailer Ledger */}
            <TabsContent value="retailer-ledger">
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="flex items-center space-x-2">
                      <Store className="h-5 w-5" />
                      <span>Retailer Ledger</span>
                    </CardTitle>
                    <div className="w-64">
                      <AsyncRetailerSelect
                        value={selectedRetailer === "all" ? "" : selectedRetailer}
                        onChange={(retailerId) => setSelectedRetailer(retailerId || "all")}
                        placeholder="Select retailer"
                        className="w-full"
                      />
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  {selectedRetailer === "all" ? (
                    <>
                      <div className="text-sm text-muted-foreground mb-4">
                        Summary of all retailer balances including sales, payments, udhaar, and shortfall amounts
                      </div>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Retailer Name</TableHead>
                            <TableHead className="hidden md:table-cell">Phone</TableHead>
                            <TableHead className="text-right">Total Sales</TableHead>
                            <TableHead className="text-right">Total Payments</TableHead>
                            <TableHead className="text-right">Udhaar Balance</TableHead>
                            <TableHead className="text-right">Shortfall</TableHead>
                            <TableHead className="text-center">Invoices</TableHead>
                            <TableHead className="hidden lg:table-cell">Last Sale</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {retailerSummaryLoading && retailerSummaryData.length === 0 ? (
                            <TableRow>
                              <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                                Loading retailer summary...
                              </TableCell>
                            </TableRow>
                          ) : (
                            <>
                              {retailerSummaryData.map((summary) => (
                                <TableRow key={summary.retailerId}>
                                  <TableCell className="font-medium">{summary.retailerName}</TableCell>
                                  <TableCell className="hidden md:table-cell">{summary.phone || "-"}</TableCell>
                                  <TableCell className="text-right">{formatCurrency(summary.totalSales)}</TableCell>
                                  <TableCell className="text-right text-green-600">{formatCurrency(summary.totalPayments)}</TableCell>
                                  <TableCell className={`text-right font-medium ${parseFloat(summary.udhaaarBalance) > 0 ? "text-amber-600" : "text-green-600"}`}>
                                    {formatCurrency(summary.udhaaarBalance)}
                                  </TableCell>
                                  <TableCell className={`text-right font-medium ${parseFloat(summary.shortfallBalance) > 0 ? "text-red-600" : "text-green-600"}`}>
                                    {formatCurrency(summary.shortfallBalance)}
                                  </TableCell>
                                  <TableCell className="text-center">
                                    <Badge variant="outline">{summary.invoiceCount}</Badge>
                                  </TableCell>
                                  <TableCell className="hidden lg:table-cell">
                                    {summary.lastSaleDate ? format(new Date(summary.lastSaleDate), "dd/MM/yyyy") : "-"}
                                  </TableCell>
                                </TableRow>
                              ))}
                              {retailerSummaryData.length === 0 && (
                                <TableRow>
                                  <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                                    No retailers found
                                  </TableCell>
                                </TableRow>
                              )}
                            </>
                          )}
                        </TableBody>
                      </Table>
                    </>
                  ) : (
                    <>
                      {retailerLedgerData.length > 0 && (
                        <div className="mb-4 p-4 bg-blue-50 rounded-lg">
                          <h3 className="font-semibold mb-2">Period Summary</h3>
                          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                            <div>
                              <p className="text-sm text-muted-foreground">Opening Balance</p>
                              <p className="text-lg font-semibold">
                                {formatCurrency(retailerLedgerData.find((e: any) => e.boundaryType === 'period-opening')?.balance || 0)}
                              </p>
                            </div>
                            <div>
                              <p className="text-sm text-muted-foreground">Total Invoices</p>
                              <p className="text-lg font-semibold text-red-600">
                                {formatCurrency(retailerTotalInvoices)}
                              </p>
                            </div>
                            <div>
                              <p className="text-sm text-muted-foreground">Total Payments</p>
                              <p className="text-lg font-semibold text-green-600">
                                {formatCurrency(retailerTotalPayments)}
                              </p>
                            </div>
                            <div>
                              <p className="text-sm text-muted-foreground">Closing Balance</p>
                              <p className="text-lg font-semibold">
                                {formatCurrency(retailerLedgerData.find((e: any) => e.boundaryType === 'period-closing')?.balance || 0)}
                              </p>
                            </div>
                          </div>
                        </div>
                      )}
                      <div className="text-sm text-muted-foreground mb-4">
                        Detailed transaction history including sales and payments
                      </div>
                      <TooltipProvider>
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Date</TableHead>
                              <TableHead>Description</TableHead>
                              <TableHead>
                                <Tooltip>
                                  <TooltipTrigger className="flex items-center gap-1 cursor-help">
                                    Debit
                                    <Info className="h-3 w-3" />
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    <p>Sales invoices (goods sold to retailer)</p>
                                  </TooltipContent>
                                </Tooltip>
                              </TableHead>
                              <TableHead>
                                <Tooltip>
                                  <TooltipTrigger className="flex items-center gap-1 cursor-help">
                                    Credit
                                    <Info className="h-3 w-3" />
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    <p>Payments received from retailer</p>
                                  </TooltipContent>
                                </Tooltip>
                              </TableHead>
                              <TableHead>Balance</TableHead>
                            </TableRow>
                          </TableHeader>
                        <TableBody>
                          {retailerLedgerLoading && retailerLedgerData.length === 0 ? (
                            <TableRow>
                              <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">
                                Loading transactions...
                              </TableCell>
                            </TableRow>
                          ) : (
                            <>
                              {retailerLedgerData.map((entry: any, index: number) => {
                                const isPeriodBoundary = entry.isPeriodBoundary || false;
                                const isDayBoundary = entry.isDayBoundary || false;
                                const isRegularTransaction = !isPeriodBoundary && !isDayBoundary;

                                return (
                                  <TableRow 
                                    key={index}
                                    className={
                                      isPeriodBoundary 
                                        ? 'bg-blue-50 font-bold border-t-2 border-b-2 border-blue-200' 
                                        : isDayBoundary 
                                        ? 'bg-gray-50 font-semibold border-t border-b border-gray-200' 
                                        : 'hover:bg-gray-50'
                                    }
                                  >
                                    <TableCell>{format(new Date(entry.date), "dd/MM/yyyy")}</TableCell>
                                    <TableCell>
                                      {entry.description}
                                    </TableCell>
                                    <TableCell>{entry.debit > 0 ? formatCurrency(entry.debit) : "-"}</TableCell>
                                    <TableCell className="text-green-600">
                                      {entry.credit > 0 ? formatCurrency(entry.credit) : "-"}
                                    </TableCell>
                                    <TableCell className={`${entry.balance > 0 ? "text-amber-600" : "text-green-600"} ${isPeriodBoundary ? "font-bold text-lg" : isDayBoundary ? "font-semibold" : "font-medium"}`}>
                                      {formatCurrency(entry.balance)}
                                    </TableCell>
                                  </TableRow>
                                );
                              })}
                              {retailerLedgerData.length === 0 && (
                                <TableRow>
                                  <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">
                                    No transactions found for this retailer in the selected period
                                  </TableCell>
                                </TableRow>
                              )}
                            </>
                          )}
                        </TableBody>
                      </Table>
                      </TooltipProvider>
                    </>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* 4. Udhaar Book */}
            <TabsContent value="udhaar-book">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center space-x-2">
                    <AlertCircle className="h-5 w-5" />
                    <span>Udhaar Book - Outstanding Credit Balances</span>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Retailer</TableHead>
                        <TableHead>Total Sales</TableHead>
                        <TableHead>Total Payments</TableHead>
                        <TableHead>Outstanding Balance</TableHead>
                        <TableHead>Shortfall Amount</TableHead>
                        <TableHead>Invoices</TableHead>
                        <TableHead>Last Sale Date</TableHead>
                      </TableRow>
                    </TableHeader>
                      <TableBody>
                        {udhaarBookLoading && udhaarBookData.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                              Loading outstanding balances...
                            </TableCell>
                          </TableRow>
                        ) : (
                          <>
                            {udhaarBookData.map((entry: any, index: number) => (
                              <TableRow key={index}>
                              <TableCell className="font-medium">{entry.retailerName}</TableCell>
                              <TableCell>{formatCurrency(entry.totalSales)}</TableCell>
                              <TableCell className="text-green-600">{formatCurrency(entry.totalPayments)}</TableCell>
                              <TableCell className="text-amber-600 font-bold">
                                {(() => {
                                  const balance = entry.udhaarBalance ?? entry.udhaaarBalance;
                                  return typeof balance === 'number' ? formatCurrency(balance) : '-';
                                })()}
                              </TableCell>
                              <TableCell className="text-red-600 font-medium">
                                {parseFloat(entry.shortfallBalance || "0") > 0 
                                  ? formatCurrency(entry.shortfallBalance) 
                                  : "-"
                                }
                              </TableCell>
                              <TableCell>
                                <Badge variant="outline">{entry.invoiceCount}</Badge>
                              </TableCell>
                              <TableCell>
                                {entry.lastSaleDate ? format(new Date(entry.lastSaleDate), "dd/MM/yyyy") : "-"}
                              </TableCell>
                              </TableRow>
                            ))}
                            {udhaarBookData.length === 0 && (
                              <TableRow>
                                <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                                  No outstanding credit balances found
                                </TableCell>
                            </TableRow>
                          )}
                        </>
                      )}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </TabsContent>

            {/* 5. Crate Ledger */}
          </Tabs>
        </main>
      </div>

      {/* Delete Transaction Confirmation Dialog */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Transaction</AlertDialogTitle>
            <AlertDialogDescription>
              {transactionToDelete?.referenceType === 'Bank Transfer Out' || transactionToDelete?.referenceType === 'Bank Transfer In' 
                ? "Are you sure you want to delete this bank transfer? This action cannot be undone and will remove both the source and destination entries, recalculating balances for both accounts."
                : "Are you sure you want to delete this transaction? This action cannot be undone and will also remove any related cashbook entries."
              }
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={cancelDeleteTransaction}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDeleteTransaction}
              disabled={deleteTransactionMutation.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteTransactionMutation.isPending ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Edit Deposit/Withdrawal Dialog */}
      {transactionToEdit && transactionToEdit.transactionType && (
        <ManualBankTransactionForm
          open={editDepositWithdrawalDialogOpen}
          onOpenChange={setEditDepositWithdrawalDialogOpen}
          preSelectedBankAccountId={transactionToEdit.bankAccountId}
          preSelectedTransactionType={transactionToEdit.transactionType}
          editMode={true}
          existingTransaction={{
            id: transactionToEdit.id,
            amount: transactionToEdit.amount,
            date: transactionToEdit.date,
            source: transactionToEdit.source,
            destination: transactionToEdit.destination,
          }}
        />
      )}

      {/* Edit Transfer Dialog */}
      {transactionToEdit && transactionToEdit.id && !transactionToEdit.transactionType && (
        <BankTransferForm
          open={editTransferDialogOpen}
          onOpenChange={setEditTransferDialogOpen}
          editMode={true}
          existingTransfer={{
            id: transactionToEdit.id,
            sourceAccountId: transactionToEdit.sourceAccountId,
            destinationAccountId: transactionToEdit.destinationAccountId,
            amount: transactionToEdit.amount,
            date: transactionToEdit.date,
          }}
        />
      )}
    </AppLayout>);
}