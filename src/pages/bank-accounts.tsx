import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import AppLayout from "@/components/layout/app-layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { DataTable } from "@/components/ui/data-table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { Search, Plus, Edit, Trash2, ArrowDownToLine, ArrowUpFromLine, ArrowRightLeft } from "lucide-react";
import BankAccountForm from "@/components/forms/bank-account-form";
import ManualBankTransactionForm from "@/components/forms/manual-bank-transaction-form";
import BankTransferForm from "@/components/forms/bank-transfer-form";
import { useToast } from "@/hooks/use-toast";
import { authenticatedApiRequest } from "@/lib/auth";
import { PaginationOptions, PaginatedResult, BankAccount } from "../../shared/schema";
import { PermissionGuard } from "@/components/ui/permission-guard";
import { PERMISSIONS } from "../../shared/permissions";
import { ErrorBoundary } from "@/components/error-boundary";
import { Skeleton } from "@/components/ui/skeleton";

export default function BankAccounts() {
  const [paginationOptions, setPaginationOptions] = useState<PaginationOptions>({
    page: 1,
    limit: 10,
    search: "",
    sortBy: "name",
    sortOrder: "asc"
  });
  const [searchInput, setSearchInput] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [selectedBankAccount, setSelectedBankAccount] = useState<BankAccount | null>(null);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [bankAccountToDelete, setBankAccountToDelete] = useState<BankAccount | null>(null);
  const [isTransactionFormOpen, setIsTransactionFormOpen] = useState(false);
  const [selectedBankAccountForTransaction, setSelectedBankAccountForTransaction] = useState<BankAccount | null>(null);
  const [selectedTransactionType, setSelectedTransactionType] = useState<'deposit' | 'withdrawal' | null>(null);
  const [isTransferFormOpen, setIsTransferFormOpen] = useState(false);
  const [selectedSourceAccountForTransfer, setSelectedSourceAccountForTransfer] = useState<BankAccount | null>(null);

  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: bankAccountsResult, isLoading, isFetching, isError, error } = useQuery<PaginatedResult<BankAccount>>({
    queryKey: ["/api/bank-accounts", paginationOptions, statusFilter],
    placeholderData: (prev) => prev,
    queryFn: async () => {
      const params = new URLSearchParams();
      params.append('paginated', 'true');
      if (paginationOptions.page) params.append('page', paginationOptions.page.toString());
      if (paginationOptions.limit) params.append('limit', paginationOptions.limit.toString());
      if (paginationOptions.search) params.append('search', paginationOptions.search);
      if (paginationOptions.sortBy) params.append('sortBy', paginationOptions.sortBy);
      if (paginationOptions.sortOrder) params.append('sortOrder', paginationOptions.sortOrder);
      
      // Only add status filter if it's not "all"
      if (statusFilter !== "all") {
        params.append("status", statusFilter);
      }
      
      const response = await authenticatedApiRequest("GET", `/api/bank-accounts?${params.toString()}`);
      return response.json();
    },
  });

  const deleteAccountMutation = useMutation({
    mutationFn: async (id: string) => {
      await authenticatedApiRequest("DELETE", `/api/bank-accounts/${id}`);
    },
    onSuccess: () => {
      toast({
        title: "Bank account deleted",
        description: "Bank account has been deleted successfully",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/bank-accounts"] });
      setIsDeleteDialogOpen(false);
      setBankAccountToDelete(null);
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to delete bank account",
        variant: "destructive",
      });
    },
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

  const handleStatusFilterChange = (status: string) => {
    setStatusFilter(status);
    setPaginationOptions(prev => ({ ...prev, page: 1 }));
  };
  
  const handleSortChange = (sortBy: string, sortOrder: string) => {
    setPaginationOptions(prev => ({ ...prev, sortBy, sortOrder: sortOrder as 'asc' | 'desc' }));
  };

  const handleCreate = () => {
    setSelectedBankAccount(null);
    setIsFormOpen(true);
  };

  const handleEdit = (bankAccount: BankAccount) => {
    setSelectedBankAccount(bankAccount);
    setIsFormOpen(true);
  };

  const handleDelete = (bankAccount: BankAccount) => {
    setBankAccountToDelete(bankAccount);
    setIsDeleteDialogOpen(true);
  };

  const handleDeposit = (bankAccount: BankAccount) => {
    setSelectedBankAccountForTransaction(bankAccount);
    setSelectedTransactionType('deposit');
    setIsTransactionFormOpen(true);
  };

  const handleWithdraw = (bankAccount: BankAccount) => {
    setSelectedBankAccountForTransaction(bankAccount);
    setSelectedTransactionType('withdrawal');
    setIsTransactionFormOpen(true);
  };

  const handleTransfer = (bankAccount: BankAccount) => {
    setSelectedSourceAccountForTransfer(bankAccount);
    setIsTransferFormOpen(true);
  };

  const handleCloseTransferForm = (open: boolean) => {
    setIsTransferFormOpen(open);
    if (!open) {
      setSelectedSourceAccountForTransfer(null);
    }
  };

  const handleCloseTransactionForm = (open: boolean) => {
    setIsTransactionFormOpen(open);
    if (!open) {
      setSelectedBankAccountForTransaction(null);
      setSelectedTransactionType(null);
    }
  };

  const confirmDelete = () => {
    if (bankAccountToDelete) {
      deleteAccountMutation.mutate(bankAccountToDelete.id);
    }
  };

  const formatBalance = (balance: string | number | null | undefined) => {
    if (!balance && balance !== 0) return "₹0.00";
    const num = parseFloat(String(balance));
    if (isNaN(num)) return "₹0.00";
    return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const calculateUsagePercentage = (balance: string | number, usageLimit: string | number | null, accountType: string) => {
    if (accountType !== 'CC' && accountType !== 'OD') return null;
    if (!usageLimit) return null;
    
    const balanceNum = parseFloat(String(balance || 0));
    const limitNum = parseFloat(String(usageLimit));
    
    if (limitNum === 0) return 0;
    
    // For CC/OD accounts, negative balance means usage
    // Available = balance + usageLimit
    // Used = usageLimit - available = usageLimit - (balance + usageLimit) = -balance
    const used = Math.max(0, -balanceNum); // Only count negative balance as usage
    const percentage = (used / limitNum) * 100;
    
    return Math.min(100, Math.max(0, percentage));
  };

  const calculateRemainingLimit = (balance: string | number, usageLimit: string | number | null, accountType: string): number | null => {
    // Only CC and OD accounts have usage limits
    if (accountType !== 'CC' && accountType !== 'OD') return null;
    if (!usageLimit) return null;
    
    const balanceNum = parseFloat(String(balance || 0));
    const limitNum = parseFloat(String(usageLimit));
    
    if (isNaN(balanceNum) || isNaN(limitNum)) return null;
    
    // Formula: usageLimit + balance
    // This represents total available funds (limit + current balance)
    const remaining = limitNum + balanceNum;
    
    // Clamp to zero for better UX (don't show negative remaining limit)
    return Math.max(0, remaining);
  };

  const getUsageColor = (percentage: number | null) => {
    if (percentage === null) return 'default';
    if (percentage >= 90) return 'destructive';
    if (percentage >= 70) return 'warning';
    return 'default';
  };

  const columns = [
    {
      accessorKey: "name",
      header: "Account Name",
    },
    {
      accessorKey: "accountNumber",
      header: "Account Number",
    },
    {
      accessorKey: "bankName",
      header: "Bank Name",
    },
    {
      accessorKey: "accountType",
      header: "Account Type",
      cell: (value: string) => {
        const typeLabels: Record<string, string> = {
          'Savings': 'Savings',
          'Current': 'Current',
          'CC': 'Cash Credit',
          'OD': 'Overdraft'
        };
        return (
          <Badge variant={value === 'CC' || value === 'OD' ? 'secondary' : 'outline'}>
            {typeLabels[value] || value}
          </Badge>
        );
      },
    },
    {
      accessorKey: "balance",
      header: "Balance / Usage",
      cell: (value: string, item: BankAccount) => {
        const balanceNum = parseFloat(value || '0');
        const isNegative = balanceNum < 0;
        const usagePercentage = calculateUsagePercentage(value, item.usageLimit, item.accountType);
        const remainingLimit = calculateRemainingLimit(value, item.usageLimit, item.accountType);
        
        return (
          <div className="space-y-1">
            <div className={`font-medium ${isNegative ? 'text-red-600' : 'text-green-600'}`}>
              {formatBalance(value)}
            </div>
            {(item.accountType === 'CC' || item.accountType === 'OD') && item.usageLimit && (
              <div className="space-y-1">
                {remainingLimit !== null && (
                  <div className="text-sm text-green-600">
                    Available: {formatBalance(remainingLimit.toFixed(2))}
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <Progress 
                    value={usagePercentage || 0} 
                    className="h-2 w-24"
                  />
                  <span className="text-xs text-muted-foreground">
                    {usagePercentage?.toFixed(0)}%
                  </span>
                </div>
                <div className="text-xs text-muted-foreground">
                  Limit: {formatBalance(item.usageLimit)}
                </div>
              </div>
            )}
          </div>
        );
      },
    },
    {
      accessorKey: "ifscCode",
      header: "IFSC Code",
      cell: (value: string) => value || "-",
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
      cell: (value: string, item: BankAccount) => (
        <div className="flex items-center gap-2">
          {item.isActive && (
            <>
              <PermissionGuard permission={PERMISSIONS.CREATE_PAYMENTS}>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleDeposit(item)}
                  title="Deposit"
                >
                  <ArrowDownToLine className="h-4 w-4" />
                </Button>
              </PermissionGuard>
              <PermissionGuard permission={PERMISSIONS.CREATE_PAYMENTS}>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleWithdraw(item)}
                  title="Withdraw"
                >
                  <ArrowUpFromLine className="h-4 w-4" />
                </Button>
              </PermissionGuard>
              <PermissionGuard permission={PERMISSIONS.CREATE_PAYMENTS}>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleTransfer(item)}
                  title="Transfer"
                >
                  <ArrowRightLeft className="h-4 w-4" />
                </Button>
              </PermissionGuard>
            </>
          )}
          <PermissionGuard permission={PERMISSIONS.EDIT_PAYMENTS}>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => handleEdit(item)}
            >
              <Edit className="h-4 w-4" />
            </Button>
          </PermissionGuard>
          <PermissionGuard permission={PERMISSIONS.DELETE_PAYMENTS}>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => handleDelete(item)}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </PermissionGuard>
        </div>
      ),
    },
  ];

  if (isError) {
    return (
      <AppLayout>
        <div className="flex-1 p-3 sm:p-4">
          <div className="text-center">
            <p className="text-destructive">Error loading bank accounts: {error?.message}</p>
            <Button onClick={() => queryClient.invalidateQueries({ queryKey: ["/api/bank-accounts"] })}>
              Retry
            </Button>
          </div>
        </div>
      </AppLayout>
    );
  }

  return (
    <ErrorBoundary>
      <AppLayout>
        <div className="flex-1 flex flex-col">
          <header className="bg-card border-b border-border px-4 py-2">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-xl sm:text-2xl font-semibold text-foreground">Bank Accounts</h2>
                <p className="text-xs sm:text-sm text-muted-foreground">
                  Manage your bank accounts (Savings, Current, CC, OD) and track balances. CC and OD accounts show usage against their limits. View detailed transactions in the Ledgers page where Credit = Money In and Debit = Money Out.
                </p>
              </div>
              <PermissionGuard permission={PERMISSIONS.CREATE_PAYMENTS}>
                <Button onClick={handleCreate}>
                  <Plus className="h-4 w-4 mr-2" />
                  Add Bank Account
                </Button>
              </PermissionGuard>
            </div>
          </header>

          <main className="flex-1 overflow-auto p-3 sm:p-4">
            <Card>
              <CardHeader>
                <div className="flex flex-col gap-3">
                  <CardTitle>All Bank Accounts</CardTitle>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <div className="relative flex-1 max-w-sm">
                      <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                      <Input
                        placeholder="Search by name, account number, or bank..."
                        value={searchInput}
                        onChange={handleSearchInputChange}
                        className="pl-8"
                      />
                    </div>
                    <Select
                      value={statusFilter}
                      onValueChange={handleStatusFilterChange}
                    >
                      <SelectTrigger className="w-full sm:w-48">
                        <SelectValue placeholder="Filter by status" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Accounts</SelectItem>
                        <SelectItem value="active">Active</SelectItem>
                        <SelectItem value="inactive">Inactive</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {isLoading ? (
                  <div className="space-y-4">
                    {[...Array(5)].map((_, i) => (
                      <Skeleton key={i} className="h-12 w-full" />
                    ))}
                  </div>
                ) : (
                  <>
                    <DataTable
                      data={bankAccountsResult?.data || []}
                      columns={columns}
                      paginationMetadata={bankAccountsResult?.pagination}
                      onPageChange={handlePageChange}
                      onPageSizeChange={handlePageSizeChange}
                      onSortChange={(column: string, direction: string) => handleSortChange(column, direction)}
                      isLoading={isFetching}
                      rowKey="id"
                      searchTerm=""
                      hasActiveFilters={false}
                    />
                  </>
                )}
              </CardContent>
            </Card>
          </main>
        </div>

        <BankAccountForm
          open={isFormOpen}
          onOpenChange={setIsFormOpen}
          bankAccount={selectedBankAccount}
        />

        <ManualBankTransactionForm
          open={isTransactionFormOpen}
          onOpenChange={handleCloseTransactionForm}
          preSelectedBankAccountId={selectedBankAccountForTransaction?.id}
          preSelectedTransactionType={selectedTransactionType || undefined}
        />

        <BankTransferForm
          open={isTransferFormOpen}
          onOpenChange={handleCloseTransferForm}
          preSelectedSourceAccountId={selectedSourceAccountForTransfer?.id}
        />

        <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete Bank Account</AlertDialogTitle>
              <AlertDialogDescription>
                Are you sure you want to delete "{bankAccountToDelete?.name}"? This action cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={confirmDelete}
                disabled={deleteAccountMutation.isPending}
              >
                {deleteAccountMutation.isPending ? "Deleting..." : "Delete"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </AppLayout>
    </ErrorBoundary>
  );
}