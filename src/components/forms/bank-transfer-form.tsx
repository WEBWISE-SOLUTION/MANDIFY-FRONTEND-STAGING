import React, { useEffect, useMemo } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { authenticatedApiRequest } from "@/lib/auth";
import { ErrorBoundary } from "@/components/error-boundary";
import { BankAccount } from "../../../shared/schema";

// TypeScript interface for day closing balance API response
interface DayClosingBalanceResponse {
  date: string;
  balance: string;
  accountName: string;
  accountNumber: string;
}

const bankTransferFormSchema = z.object({
  sourceAccountId: z.string().min(1, "Source account is required"),
  destinationAccountId: z.string().min(1, "Destination account is required"),
  amount: z.string().min(1, "Amount is required").refine((val) => {
    const num = parseFloat(val);
    return !isNaN(num) && num > 0;
  }, "Amount must be a positive number"),
  date: z.string().min(1, "Date is required"),
}).refine((data) => data.sourceAccountId !== data.destinationAccountId, {
  message: "Source and destination accounts must be different",
  path: ["destinationAccountId"],
});

interface BankTransferFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preSelectedSourceAccountId?: string;
  editMode?: boolean;
  existingTransfer?: {
    id: string;
    sourceAccountId: string;
    destinationAccountId: string;
    amount: string;
    date: Date;
  };
}

function formatBalance(balance: string | number | null | undefined) {
  if (!balance && balance !== 0) return "₹0.00";
  const num = parseFloat(String(balance));
  if (isNaN(num)) return "₹0.00";
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function BankTransferFormInner({ open, onOpenChange, preSelectedSourceAccountId, editMode = false, existingTransfer }: BankTransferFormProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const form = useForm<z.infer<typeof bankTransferFormSchema>>({
    resolver: zodResolver(bankTransferFormSchema),
    defaultValues: editMode && existingTransfer
      ? {
          sourceAccountId: existingTransfer.sourceAccountId,
          destinationAccountId: existingTransfer.destinationAccountId,
          amount: existingTransfer.amount,
          date: new Date(existingTransfer.date).toISOString().slice(0, 10),
        }
      : {
          sourceAccountId: "",
          destinationAccountId: "",
          amount: "",
          date: new Date().toISOString().slice(0, 10),
        },
  });

  useEffect(() => {
    if (preSelectedSourceAccountId) {
      form.setValue("sourceAccountId", preSelectedSourceAccountId);
    }
  }, [preSelectedSourceAccountId]);

  // Reset form when existing transfer data changes (for edit mode)
  useEffect(() => {
    if (editMode && existingTransfer && open) {
      form.reset({
        sourceAccountId: existingTransfer.sourceAccountId,
        destinationAccountId: existingTransfer.destinationAccountId,
        amount: existingTransfer.amount,
        date: new Date(existingTransfer.date).toISOString().slice(0, 10),
      });
    } else if (!editMode && open) {
      form.reset({
        sourceAccountId: preSelectedSourceAccountId || "",
        destinationAccountId: "",
        amount: "",
        date: new Date().toISOString().slice(0, 10),
      });
    }
  }, [editMode, existingTransfer, open, form, preSelectedSourceAccountId]);

  const { data: bankAccounts } = useQuery<BankAccount[]>({
    queryKey: ["/api/bank-accounts"],
    queryFn: async () => {
      const res = await authenticatedApiRequest("GET", "/api/bank-accounts");
      return res.json();
    },
  });

  const activeAccounts = useMemo(() => (bankAccounts || []).filter((a) => a.isActive), [bankAccounts]);

  const preselectedInvalid = useMemo(() => {
    if (!preSelectedSourceAccountId) return false;
    return !activeAccounts.some(a => a.id === preSelectedSourceAccountId);
  }, [preSelectedSourceAccountId, activeAccounts]);

  const mutation = useMutation({
    mutationFn: async (values: z.infer<typeof bankTransferFormSchema>) => {
      const { sourceAccountId, destinationAccountId, ...payload } = values;
      
      let endpoint: string;
      let method: "POST" | "PUT";
      
      if (editMode && existingTransfer) {
        endpoint = `/api/bank-accounts/transfers/${existingTransfer.id}`;
        method = "PUT";
      } else {
        endpoint = `/api/bank-accounts/${sourceAccountId}/transfer/${destinationAccountId}`;
        method = "POST";
      }
      
      const res = await authenticatedApiRequest(method, endpoint, payload);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error || `Failed to ${editMode ? 'update' : 'create'} bank transfer`);
      }
      return res.json();
    },
    onSuccess: () => {
      const action = editMode ? "updated" : "completed";
      toast({ title: "Transfer successful", description: `Bank transfer ${action} successfully` });
      queryClient.invalidateQueries({ queryKey: ["/api/bank-accounts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ledgers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/bankbook"] });
      onOpenChange(false);
      form.reset();
    },
    onError: (error: any) => {
      toast({ title: "Transfer failed", description: error.message || "Unable to create transfer", variant: "destructive" });
    },
  });

  const onSubmit = (values: z.infer<typeof bankTransferFormSchema>) => {
    if (preselectedInvalid) {
      toast({
        title: "Invalid source account",
        description: "The preselected source account is inactive or not found. Please refresh or choose another account.",
        variant: "destructive",
      });
      return;
    }
    mutation.mutate(values);
  };

  const watchedDate = form.watch('date');
  const watchedSourceId = form.watch('sourceAccountId');
  const watchedDestinationId = form.watch('destinationAccountId');

  const selectedSource = activeAccounts.find(a => a.id === watchedSourceId);
  const selectedDestination = activeAccounts.find(a => a.id === watchedDestinationId);

  // Fetch source account day closing balance
  const { data: sourceDayBalance, isLoading: isLoadingSourceBalance } = useQuery<DayClosingBalanceResponse | null>({
    queryKey: ['/api/bank-accounts', watchedSourceId, 'day-closing-balance', watchedDate],
    queryFn: async () => {
      if (!watchedSourceId || !watchedDate) return null;
      const res = await authenticatedApiRequest(
        'GET',
        `/api/bank-accounts/${watchedSourceId}/day-closing-balance?date=${watchedDate}`
      );
      if (!res.ok) {
        throw new Error(`Failed to fetch source account day closing balance: ${res.status} ${res.statusText}`);
      }
      return res.json();
    },
    enabled: !!watchedSourceId && !!watchedDate,
  });

  // Fetch destination account day closing balance
  const { data: destinationDayBalance, isLoading: isLoadingDestBalance } = useQuery<DayClosingBalanceResponse | null>({
    queryKey: ['/api/bank-accounts', watchedDestinationId, 'day-closing-balance', watchedDate],
    queryFn: async () => {
      if (!watchedDestinationId || !watchedDate) return null;
      const res = await authenticatedApiRequest(
        'GET',
        `/api/bank-accounts/${watchedDestinationId}/day-closing-balance?date=${watchedDate}`
      );
      if (!res.ok) {
        throw new Error(`Failed to fetch destination account day closing balance: ${res.status} ${res.statusText}`);
      }
      return res.json();
    },
    enabled: !!watchedDestinationId && !!watchedDate,
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{editMode ? "Edit Bank Transfer" : "Transfer Between Bank Accounts"}</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField
              control={form.control}
              name="sourceAccountId"
              render={({ field }) => (
                <FormItem className="md:col-span-1">
                  <FormLabel>Source Account</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange} disabled={!!preSelectedSourceAccountId || editMode}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Select source account" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {activeAccounts.map((acc) => (
                        <SelectItem key={acc.id} value={acc.id}>
                          {acc.name} - {acc.accountNumber}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {watchedSourceId && watchedDate && (
                    <div className="mt-1">
                      {isLoadingSourceBalance ? (
                        <div className="text-xs text-muted-foreground">Loading balance...</div>
                      ) : sourceDayBalance ? (
                        <div className="text-xs">
                          <span className="text-muted-foreground">Day Closing Balance: </span>
                          <span className="font-semibold text-blue-600 dark:text-blue-400">
                            {formatBalance(sourceDayBalance.balance)}
                          </span>
                        </div>
                      ) : null}
                    </div>
                  )}
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="destinationAccountId"
              render={({ field }) => (
                <FormItem className="md:col-span-1">
                  <FormLabel>Destination Account</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange} disabled={editMode}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Select destination account" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {activeAccounts
                        .filter(acc => acc.id !== form.getValues("sourceAccountId"))
                        .map((acc) => (
                          <SelectItem key={acc.id} value={acc.id}>
                            {acc.name} - {acc.accountNumber}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  {watchedDestinationId && watchedDate && (
                    <div className="mt-1">
                      {isLoadingDestBalance ? (
                        <div className="text-xs text-muted-foreground">Loading balance...</div>
                      ) : destinationDayBalance ? (
                        <div className="text-xs">
                          <span className="text-muted-foreground">Day Closing Balance: </span>
                          <span className="font-semibold text-blue-600 dark:text-blue-400">
                            {formatBalance(destinationDayBalance.balance)}
                          </span>
                        </div>
                      ) : null}
                    </div>
                  )}
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="amount"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Amount</FormLabel>
                  <FormControl>
                    <Input type="number" step="0.01" placeholder="0.00" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="date"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Transfer Date</FormLabel>
                  <FormControl>
                    <Input type="date" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {preselectedInvalid && (
              <div className="md:col-span-2 text-xs text-destructive">
                Selected source account is inactive or unavailable. Please refresh or select another account.
              </div>
            )}

            <div className="md:col-span-2 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button type="submit" disabled={mutation.isPending || preselectedInvalid}>
                {mutation.isPending ? "Transferring..." : "Transfer"}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

export default function BankTransferForm(props: BankTransferFormProps) {
  return (
    <ErrorBoundary>
      <BankTransferFormInner {...props} />
    </ErrorBoundary>
  );
}
