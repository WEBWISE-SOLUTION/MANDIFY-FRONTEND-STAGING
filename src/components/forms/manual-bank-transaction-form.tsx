import React, { useEffect, useMemo, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  RadioGroup,
  RadioGroupItem,
} from '@/components/ui/radio-group';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { authenticatedApiRequest } from '@/lib/auth';
import { ErrorBoundary } from '@/components/error-boundary';
import { BankAccount, TenantSettings } from '../../../shared/schema';

// TypeScript interfaces for day closing balance API responses
interface DayClosingBalanceResponse {
  date: string;
  balance: string;
  accountName: string;
  accountNumber: string;
}

interface CashDayClosingBalanceResponse {
  date: string;
  balance: string;
}

type ManualBankTransactionFormData = {
  transactionType: 'deposit' | 'withdrawal';
  bankAccountId: string;
  amount: string;
  date: string;
  source?: 'cash' | 'external';
  destination?: 'cash' | 'external';
};

interface ManualBankTransactionFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preSelectedBankAccountId?: string;
  preSelectedTransactionType?: 'deposit' | 'withdrawal';
  editMode?: boolean;
  existingTransaction?: {
    id: string;
    amount: string;
    date: Date;
    source?: 'cash' | 'external';
    destination?: 'cash' | 'external';
  };
}

function ManualBankTransactionFormComponent({
  open,
  onOpenChange,
  preSelectedBankAccountId,
  preSelectedTransactionType,
  editMode = false,
  existingTransaction,
}: ManualBankTransactionFormProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();



  // Fetch tenant settings for cash balance
  const { data: tenantSettingsData, isLoading: isLoadingTenantSettings } = useQuery<TenantSettings>({
    queryKey: ["/api/tenants/current/settings"],
    queryFn: async (): Promise<TenantSettings> => {
      const res = await authenticatedApiRequest("GET", "/api/tenants/current/settings");
      if (!res.ok) {
        throw new Error(`Failed to fetch tenant settings: ${res.status} ${res.statusText}`);
      }
      return res.json();
    },
  });

  const cashBalance = tenantSettingsData?.cashBalance ?? '0.00';
  const cashBalanceRef = useRef(cashBalance);
  
  // Update ref when cash balance changes
  useEffect(() => {
    cashBalanceRef.current = cashBalance;
  }, [cashBalance]);

  // Fetch bank accounts (must be before schema creation)
  const { data: bankAccounts = [], isLoading: isLoadingBankAccounts } = useQuery({
    queryKey: ["/api/bank-accounts"],
    queryFn: async () => {
      const res = await authenticatedApiRequest("GET", "/api/bank-accounts");
      const result = await res.json();
      return Array.isArray(result) ? result : (result.data || []);
    },
    select: (accounts: BankAccount[]) => accounts.filter(a => a.isActive),
  });

  // Create stable schema with superRefine for dynamic validation
  const manualBankTransactionSchema = useMemo(() => {
    return z.object({
      transactionType: z.enum(['deposit', 'withdrawal']),
      bankAccountId: z.string().min(1, 'Bank account is required'),
      amount: z.string().min(1, 'Amount is required').refine((val) => {
        const num = parseFloat(val);
        return !isNaN(num) && num > 0;
      }, 'Amount must be a positive number'),
      date: z.string().min(1, 'Date is required'),
      source: z.enum(['cash', 'external']).optional(),
      destination: z.enum(['cash', 'external']).optional()
    }).refine((data) => {
      // If transaction type is deposit, source is required
      if (data.transactionType === 'deposit' && !data.source) {
        return false;
      }
      return true;
    }, {
      message: 'Source is required for deposits',
      path: ['source']
    }).refine((data) => {
      // If transaction type is withdrawal, destination is required
      if (data.transactionType === 'withdrawal' && !data.destination) {
        return false;
      }
      return true;
    }, {
      message: 'Destination is required for withdrawals',
      path: ['destination']
    }).superRefine((data, ctx) => {
      // Validate cash balance for cash deposits using current ref value
      if (data.transactionType === 'deposit' && data.source === 'cash') {
        const amount = parseFloat(data.amount);
        const availableCash = parseFloat(cashBalanceRef.current);
        if (amount > availableCash) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Insufficient cash balance. Available: ₹${availableCash.toFixed(2)}`,
            path: ['amount']
          });
        }
      }

      // Advisory client-side check for withdrawals on Savings/Current for today or future dates
      if (data.transactionType === 'withdrawal') {
        const selectedAccount = (bankAccounts || []).find(a => a.id === data.bankAccountId);
        if (selectedAccount && selectedAccount.accountType !== 'CC' && selectedAccount.accountType !== 'OD') {
          const withdrawalAmount = parseFloat(data.amount);
          const currentBalance = parseFloat(String(selectedAccount.balance || '0'));

          // Compare dates (only date part)
          const today = new Date();
          today.setHours(0,0,0,0);
          const selectedDate = new Date(data.date);
          selectedDate.setHours(0,0,0,0);

          if (!isNaN(withdrawalAmount) && selectedDate >= today && withdrawalAmount > currentBalance) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `Advisory: Amount exceeds current bank balance ₹${currentBalance.toFixed(2)} for this account`,
              path: ['amount']
            });
          }
        }
      }
    });
  }, [bankAccounts]);

  // Initialize form with dynamic schema
  const form = useForm<ManualBankTransactionFormData>({
    resolver: zodResolver(manualBankTransactionSchema),
    defaultValues: editMode && existingTransaction
      ? {
          transactionType: preSelectedTransactionType || 'deposit',
          bankAccountId: preSelectedBankAccountId || '',
          amount: existingTransaction.amount,
          date: new Date(existingTransaction.date).toISOString().split('T')[0],
          source: existingTransaction.source || 'external',
          destination: existingTransaction.destination || 'external',
        }
      : {
          transactionType: preSelectedTransactionType || 'deposit',
          bankAccountId: preSelectedBankAccountId || '',
          amount: '',
          date: new Date().toISOString().split('T')[0],
          source: 'external',
          destination: 'external',
        },
  });

  const watchedTransactionType = form.watch('transactionType');
  const watchedSource = form.watch('source');
  const watchedDestination = form.watch('destination');
  const watchedDate = form.watch('date');
  const watchedBankAccountId = form.watch('bankAccountId');

  // Fetch bank day closing balance
  const { data: bankDayBalance, isLoading: isLoadingBankBalance } = useQuery<DayClosingBalanceResponse | null>({
    queryKey: ['/api/bank-accounts', watchedBankAccountId, 'day-closing-balance', watchedDate],
    queryFn: async () => {
      if (!watchedBankAccountId || !watchedDate) return null;
      const res = await authenticatedApiRequest(
        'GET',
        `/api/bank-accounts/${watchedBankAccountId}/day-closing-balance?date=${watchedDate}`
      );
      if (!res.ok) {
        throw new Error(`Failed to fetch bank day closing balance: ${res.status} ${res.statusText}`);
      }
      return res.json();
    },
    enabled: !!watchedBankAccountId && !!watchedDate,
  });

  // Fetch cash day closing balance (for deposits from cash or withdrawals to cash)
  const { data: cashDayBalance, isLoading: isLoadingCashBalance } = useQuery<CashDayClosingBalanceResponse | null>({
    queryKey: ['/api/cash/day-closing-balance', watchedDate],
    queryFn: async () => {
      if (!watchedDate) return null;
      const res = await authenticatedApiRequest(
        'GET',
        `/api/cash/day-closing-balance?date=${watchedDate}`
      );
      if (!res.ok) {
        throw new Error(`Failed to fetch cash day closing balance: ${res.status} ${res.statusText}`);
      }
      return res.json();
    },
    enabled: !!watchedDate && (
      (watchedTransactionType === 'deposit' && watchedSource === 'cash') ||
      (watchedTransactionType === 'withdrawal' && watchedDestination === 'cash')
    ),
  });

  // Effect for pre-selection and edit mode data population
  useEffect(() => {
    if (open) {
      if (editMode && existingTransaction) {
        // Reset form with existing transaction data
        form.reset({
          transactionType: preSelectedTransactionType || 'deposit',
          bankAccountId: preSelectedBankAccountId || '',
          amount: existingTransaction.amount,
          date: new Date(existingTransaction.date).toISOString().split('T')[0],
          source: existingTransaction.source || 'external',
          destination: existingTransaction.destination || 'external',
        });
      } else {
        // Handle pre-selection for new transactions
        if (preSelectedBankAccountId) {
          form.setValue('bankAccountId', preSelectedBankAccountId);
        }
        if (preSelectedTransactionType) {
          form.setValue('transactionType', preSelectedTransactionType);
        }
      }
    }
  }, [open, preSelectedBankAccountId, preSelectedTransactionType, editMode, existingTransaction, form]);

  // Mutation for transaction submission
  const transactionMutation = useMutation({
    mutationFn: async (data: ManualBankTransactionFormData) => {
      const baseEndpoint = data.transactionType === 'deposit' 
        ? `/api/bank-accounts/${data.bankAccountId}/deposit`
        : `/api/bank-accounts/${data.bankAccountId}/withdrawal`;
      
      const endpoint = editMode && existingTransaction
        ? `${baseEndpoint}/${existingTransaction.id}`
        : baseEndpoint;
      
      const method = editMode ? "PUT" : "POST";
      
      const payload = data.transactionType === 'deposit'
        ? {
            amount: data.amount,
            date: data.date,
            source: data.source,
          }
        : {
            amount: data.amount,
            date: data.date,
            destination: data.destination,
          };

      const response = await authenticatedApiRequest(method, endpoint, payload);
      return response.json();
    },
    onSuccess: (_data, variables) => {
      const kind = variables.transactionType;
      const action = editMode ? 'updated' : 'recorded';
      toast({
        title: 'Success',
        description: `Bank ${kind} ${action} successfully`,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/bank-accounts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ledgers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/bankbook"] });
      queryClient.invalidateQueries({ queryKey: ["/api/cashbook"] });
      queryClient.invalidateQueries({ queryKey: ["/api/tenants/current/settings"] });
      onOpenChange(false);
      form.reset();
    },
    onError: (error: any) => {
      toast({
        title: 'Error',
        description: error.message || `Failed to record bank ${watchedTransactionType}`,
        variant: 'destructive',
      });
    },
  });

  const onSubmit = (data: ManualBankTransactionFormData) => {
    transactionMutation.mutate(data);
  };

  const isDeposit = watchedTransactionType === 'deposit';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[calc(100vw-2rem)] sm:max-w-[600px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {editMode 
              ? (isDeposit ? 'Edit Bank Deposit' : 'Edit Bank Withdrawal')
              : (isDeposit ? 'Record Bank Deposit' : 'Record Bank Withdrawal')
            }
          </DialogTitle>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 sm:space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
              {/* Transaction Type */}
              <FormField
                control={form.control}
                name="transactionType"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Transaction Type</FormLabel>
                    <Select
                      onValueChange={field.onChange}
                      value={field.value}
                      disabled={!!preSelectedTransactionType}
                      data-testid="select-transaction-type"
                    >
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select transaction type" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="deposit">Deposit</SelectItem>
                        <SelectItem value="withdrawal">Withdrawal</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Bank Account */}
              <FormField
                control={form.control}
                name="bankAccountId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Bank Account</FormLabel>
                    <Select
                      onValueChange={field.onChange}
                      value={field.value}
                      disabled={!!preSelectedBankAccountId || isLoadingBankAccounts}
                      data-testid="select-bank-account"
                    >
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select bank account" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {bankAccounts?.map((account: BankAccount) => (
                          <SelectItem key={account.id} value={account.id}>
                            {account.name} - {account.accountNumber}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Amount */}
              <FormField
                control={form.control}
                name="amount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Amount</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        {...field}
                        data-testid="input-transaction-amount"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Date */}
              <FormField
                control={form.control}
                name="date"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Date</FormLabel>
                    <FormControl>
                      <Input
                        type="date"
                        {...field}
                        data-testid="input-transaction-date"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Bank Day Closing Balance Display */}
              {watchedBankAccountId && watchedDate && (
                <div className="md:col-span-2">
                  {isLoadingBankBalance ? (
                    <div className="flex items-center gap-2 p-3 bg-muted/50 rounded-md">
                      <span className="text-sm text-muted-foreground">Loading balance...</span>
                    </div>
                  ) : bankDayBalance ? (
                    <div className="flex items-center gap-2 p-3 bg-blue-50 dark:bg-blue-950 rounded-md">
                      <span className="text-sm font-medium">
                        Day Closing Balance ({new Date(watchedDate).toLocaleDateString()}):
                      </span>
                      <span className="text-sm font-semibold text-blue-600 dark:text-blue-400">
                        ₹{parseFloat(bankDayBalance.balance).toFixed(2)}
                      </span>
                    </div>
                  ) : null}
                </div>
              )}

              {/* Cash Day Closing Balance Display */}
              {watchedDate && 
               ((watchedTransactionType === 'deposit' && watchedSource === 'cash') ||
                (watchedTransactionType === 'withdrawal' && watchedDestination === 'cash')) && (
                <div className="md:col-span-2">
                  {isLoadingCashBalance ? (
                    <div className="flex items-center gap-2 p-3 bg-muted/50 rounded-md">
                      <span className="text-sm text-muted-foreground">Loading cash balance...</span>
                    </div>
                  ) : cashDayBalance ? (
                    <div className="flex items-center gap-2 p-3 bg-amber-50 dark:bg-amber-950 rounded-md">
                      <span className="text-sm font-medium">
                        Cash Day Closing Balance ({new Date(watchedDate).toLocaleDateString()}):
                      </span>
                      <span className="text-sm font-semibold text-amber-600 dark:text-amber-400">
                        ₹{parseFloat(cashDayBalance.balance).toFixed(2)}
                      </span>
                    </div>
                  ) : null}
                </div>
              )}

              {/* Source - conditional for deposits only */}
              {watchedTransactionType === 'deposit' && (
                <div className="md:col-span-2">
                  <FormField
                    control={form.control}
                    name="source"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Source</FormLabel>
                        <FormControl>
                          <RadioGroup
                            onValueChange={field.onChange}
                            value={field.value}
                            className="flex flex-row space-x-6"
                            data-testid="radio-transaction-source"
                          >
                            <div className="flex items-center space-x-2">
                              <RadioGroupItem value="cash" id="cash" disabled={isLoadingTenantSettings} />
                              <label htmlFor="cash">Cash</label>
                            </div>
                            <div className="flex items-center space-x-2">
                              <RadioGroupItem value="external" id="external" />
                              <label htmlFor="external">External</label>
                            </div>
                          </RadioGroup>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              )}

              {/* Destination - conditional for withdrawals only */}
              {watchedTransactionType === 'withdrawal' && (
                <div className="md:col-span-2">
                  <FormField
                    control={form.control}
                    name="destination"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Destination</FormLabel>
                        <FormControl>
                          <RadioGroup
                            onValueChange={field.onChange}
                            value={field.value}
                            className="flex flex-row space-x-6"
                            data-testid="radio-transaction-destination"
                          >
                            <div className="flex items-center space-x-2">
                              <RadioGroupItem value="cash" id="cash-destination" />
                              <label htmlFor="cash-destination">Cash</label>
                            </div>
                            <div className="flex items-center space-x-2">
                              <RadioGroupItem value="external" id="external-destination" />
                              <label htmlFor="external-destination">External</label>
                            </div>
                          </RadioGroup>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              )}

              {/* Cash Balance Display for withdrawals to cash */}
              {watchedTransactionType === 'withdrawal' && watchedDestination === 'cash' && (
                <div className="md:col-span-2">
                  {isLoadingTenantSettings ? (
                    <div className="flex items-center gap-2 p-3 bg-muted/50 rounded-md">
                      <span className="text-sm text-muted-foreground">Loading cash balance...</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 p-3 bg-green-50 dark:bg-green-950 rounded-md">
                      <span className="text-sm font-medium">Cash will be increased by withdrawal amount</span>
                      <span className="text-sm font-semibold text-green-600 dark:text-green-400">
                        New Balance: ₹{(parseFloat(cashBalance) + parseFloat(form.watch('amount') || '0')).toFixed(2)}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Cash Balance Display */}
              {watchedTransactionType === 'deposit' && watchedSource === 'cash' && (
                <div className="md:col-span-2">
                  {isLoadingTenantSettings ? (
                    <div className="flex items-center gap-2 p-3 bg-muted/50 rounded-md">
                      <span className="text-sm text-muted-foreground">Loading cash balance...</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 p-3 bg-muted/50 rounded-md">
                      <span className="text-sm font-medium">Available Cash Balance:</span>
                      <span className="text-sm font-semibold text-primary">
                        ₹{parseFloat(cashBalance).toFixed(2)}
                      </span>
                    </div>
                  )}
                </div>
              )}

            </div>

            {/* Action Buttons */}
            <div className="flex flex-col sm:flex-row justify-end gap-2 sm:gap-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                data-testid="button-cancel-transaction"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={transactionMutation.isPending}
                data-testid="button-submit-transaction"
              >
                {transactionMutation.isPending
                  ? `Recording ${isDeposit ? 'Deposit' : 'Withdrawal'}...`
                  : `Record ${isDeposit ? 'Deposit' : 'Withdrawal'}`}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

export default function ManualBankTransactionForm(
  props: ManualBankTransactionFormProps
) {
  return (
    <ErrorBoundary>
      <ManualBankTransactionFormComponent {...props} />
    </ErrorBoundary>
  );
}
