import React, { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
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
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/hooks/use-toast";
import { INVOICE_STATUS } from "../../../shared/schema";
import { authenticatedApiRequest } from "@/lib/auth";
import { ErrorBoundary } from "@/components/error-boundary";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertTriangle, AlertCircle, Loader2 } from "lucide-react";
import { AsyncRetailerSelect } from "@/components/ui/async-retailer-select";
import { format } from "date-fns";

const salesPaymentFormSchema = z.object({
  invoiceId: z.string().optional(),
  retailerId: z.string().min(1, "Retailer is required"),
  amount: z.string().min(1, "Amount is required"),
  paymentDate: z.string().min(1, "Payment date is required"),
  paymentMode: z.enum(["Cash", "Bank", "UPI", "Cheque"]),
  bankAccountId: z.string().optional(),
  chequeNumber: z.string().optional(),
  upiReference: z.string().optional(),
  notes: z.string().optional(),
});

type SalesPaymentFormData = z.infer<typeof salesPaymentFormSchema>;

interface SalesPaymentFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preSelectedInvoiceId?: string;
  paymentId?: string;
  initialData?: any;
  isBulkEdit?: boolean;
  bulkPaymentLinkId?: string;
}

export default function SalesPaymentForm({ open, onOpenChange, preSelectedInvoiceId, paymentId, initialData, isBulkEdit, bulkPaymentLinkId }: SalesPaymentFormProps) {
  const [selectedRetailer, setSelectedRetailer] = useState("");
  const [selectedInvoice, setSelectedInvoice] = useState<any>(null);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const form = useForm<SalesPaymentFormData>({
    resolver: zodResolver(salesPaymentFormSchema),
    defaultValues: {
      invoiceId: preSelectedInvoiceId || "",
      retailerId: "",
      amount: "",
      paymentDate: new Date().toISOString().split('T')[0],
      paymentMode: "Cash",
      bankAccountId: undefined,
      chequeNumber: undefined,
      upiReference: undefined,
      notes: "",
    },
  });

  const watchedPaymentMode = form.watch("paymentMode");

  // Fetch bulk payment distribution when in bulk edit mode
  const { data: bulkPaymentDetails } = useQuery<any[]>({
    queryKey: ["/api/sales-payments", { paymentLinkId: bulkPaymentLinkId }],
    queryFn: async () => {
      if (!bulkPaymentLinkId) return [];
      const response = await authenticatedApiRequest('GET', `/api/sales-payments?paymentLinkId=${bulkPaymentLinkId}&includeDetails=true`);
      return response.json();
    },
    enabled: !!bulkPaymentLinkId && isBulkEdit && open,
  });

  const { data: invoices, isError: invoicesError, error: invoicesErrorMessage } = useQuery<any[]>({
    queryKey: ["/api/sales-invoices"],
    queryFn: async () => {
      const response = await authenticatedApiRequest('GET', '/api/sales-invoices');
      return response.json();
    },
  });

  const { data: bankAccounts, isError: bankAccountsError, error: bankAccountsErrorMessage } = useQuery<any[]>({
    queryKey: ["/api/bank-accounts"],
    queryFn: async () => {
      const response = await authenticatedApiRequest('GET', '/api/bank-accounts');
      return response.json();
    },
  });

  const createSalesPaymentMutation = useMutation({
    mutationFn: async (data: SalesPaymentFormData) => {
      const response = await authenticatedApiRequest('POST', '/api/sales-payments', data);
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: "Payment recorded",
        description: "Sales payment has been recorded successfully",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/sales-payments"] });
      queryClient.invalidateQueries({ queryKey: ["/api/sales-invoices"] });
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/kpis"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ledgers/cashbook"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ledgers/bankbook"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ledgers/retailer"] });
      onOpenChange(false);
      form.reset();
      setSelectedRetailer("");
      setSelectedInvoice(null);
    },
    onError: (error: any) => {
      // Extract human-readable message from structured error response
      let errorMessage = "Failed to record payment";
      if (error?.message) {
        errorMessage = error.message;
      } else if (error?.error?.message) {
        errorMessage = error.error.message;
      } else if (typeof error === "string") {
        errorMessage = error;
      }
      
      // Map known validation errors to user-friendly messages
      if (errorMessage.toLowerCase().includes("insufficient cash balance")) {
        errorMessage = "Insufficient cash balance. Please check your cashbook balance.";
      } else if (errorMessage.toLowerCase().includes("insufficient bank balance") || errorMessage.toLowerCase().includes("insufficient balance")) {
        errorMessage = "Insufficient bank balance. Please check your bank account balance.";
      } else if (errorMessage.toLowerCase().includes("usage limit") || errorMessage.toLowerCase().includes("exceeds limit")) {
        errorMessage = "Transaction would exceed credit card or overdraft limit.";
      } else if (errorMessage.toLowerCase().includes("opening balance")) {
        errorMessage = "Cannot create payment before opening balance date.";
      }
      
      toast({
        title: "Error",
        description: errorMessage,
        variant: "destructive",
      });
    },
  });

  const updateSalesPaymentMutation = useMutation({
    mutationFn: async (data: SalesPaymentFormData) => {
      // Determine endpoint based on whether it's a bulk edit
      const endpoint = isBulkEdit && bulkPaymentLinkId
        ? `/api/sales-payments/bulk/${bulkPaymentLinkId}`
        : `/api/sales-payments/${paymentId}`;
      
      // For bulk edits, only send editable fields (not retailerId or invoiceId)
      const payload = isBulkEdit
        ? {
            amount: data.amount,
            paymentDate: data.paymentDate,
            paymentMode: data.paymentMode,
            bankAccountId: data.bankAccountId,
            chequeNumber: data.chequeNumber,
            upiReference: data.upiReference,
            notes: data.notes,
          }
        : data;
      
      const response = await authenticatedApiRequest('PUT', endpoint, payload);
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: "Payment updated",
        description: "Sales payment has been updated successfully",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/sales-payments"] });
      queryClient.invalidateQueries({ queryKey: ["/api/sales-invoices"] });
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/kpis"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ledgers/cashbook"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ledgers/bankbook"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ledgers/retailer"] });
      onOpenChange(false);
      form.reset();
      setSelectedRetailer("");
      setSelectedInvoice(null);
    },
    onError: (error: any) => {
      // Extract human-readable message from structured error response
      let errorMessage = "Failed to update payment";
      if (error?.message) {
        errorMessage = error.message;
      } else if (error?.error?.message) {
        errorMessage = error.error.message;
      } else if (typeof error === "string") {
        errorMessage = error;
      }
      
      // Map known validation errors to user-friendly messages
      let toastTitle = "Error";
      
      if (errorMessage.toLowerCase().includes("utilized") || errorMessage.toLowerCase().includes("subsequent")) {
        toastTitle = "Cannot Update Payment";
        // Keep the full backend error message as it includes date and guidance
      } else if (errorMessage.toLowerCase().includes("insufficient cash balance")) {
        errorMessage = "Insufficient cash balance. Please check your cashbook balance.";
      } else if (errorMessage.toLowerCase().includes("insufficient bank balance") || errorMessage.toLowerCase().includes("insufficient balance")) {
        errorMessage = "Insufficient bank balance. Please check your bank account balance.";
      } else if (errorMessage.toLowerCase().includes("usage limit") || errorMessage.toLowerCase().includes("exceeds limit")) {
        errorMessage = "Transaction would exceed credit card or overdraft limit.";
      } else if (errorMessage.toLowerCase().includes("opening balance")) {
        errorMessage = "Cannot update payment before opening balance date.";
      } else if (errorMessage.toLowerCase().includes("cannot update payment to this date")) {
        errorMessage = errorMessage; // Keep the specific date message from backend
      }
      
      toast({
        title: toastTitle,
        description: errorMessage,
        variant: "destructive",
      });
    },
  });

  // Filter invoices for selected retailer
  const availableInvoices = (() => {
    if (!invoices || !Array.isArray(invoices)) return [];
    
    let filtered = invoices.filter((invoice) => {
      if (!selectedRetailer) return false;
      return (
        invoice.retailerId === selectedRetailer && 
        invoice.status !== INVOICE_STATUS.PAID
      );
    });

    // Ensure preselected invoice is always included, even if it would be filtered out
    if (preSelectedInvoiceId) {
      const preselectedInvoice = invoices.find(invoice => invoice.id === preSelectedInvoiceId);
      if (preselectedInvoice && !filtered.some(invoice => invoice.id === preSelectedInvoiceId)) {
        filtered = [preselectedInvoice, ...filtered];
      }
    }

    // Ensure current invoice is included when editing (even if status is Paid)
    if (paymentId && initialData?.invoiceId) {
      const currentInvoice = invoices.find(invoice => invoice.id === initialData.invoiceId);
      if (currentInvoice && !filtered.some(invoice => invoice.id === initialData.invoiceId)) {
        filtered = [currentInvoice, ...filtered];
      }
    }

    return filtered;
  })();

  const handleRetailerChange = (retailerId: string) => {
    setSelectedRetailer(retailerId);
    form.setValue("retailerId", retailerId);
    form.setValue("invoiceId", "");
    setSelectedInvoice(null);
  };

  const handleInvoiceChange = (invoiceId: string) => {
    const invoice = invoices?.find(inv => inv.id === invoiceId);
    setSelectedInvoice(invoice);
    form.setValue("invoiceId", invoiceId);
    
    if (invoice) {
      // Set the outstanding amount as default
      const outstandingAmount = parseFloat(invoice.udhaaarAmount || "0").toFixed(2);
      form.setValue("amount", outstandingAmount);
    }
  };

  const onSubmit = async (data: SalesPaymentFormData) => {
    try {
      setSubmissionError(null);
      // Basic client-side validations
      // Invoice is only required in create mode, not edit mode (on-account payments are valid)
      if (!paymentId && !data.invoiceId) throw new Error('Please select an invoice');
      if (!data.retailerId) throw new Error('Please select a retailer');
      const amt = parseFloat(data.amount);
      if (isNaN(amt) || amt <= 0) throw new Error('Invalid payment amount');
      if ((data.paymentMode === 'Bank' || data.paymentMode === 'UPI') && !data.bankAccountId) throw new Error('Bank account is required');
      if (data.paymentMode === 'Cheque' && !data.chequeNumber) throw new Error('Cheque number is required');

      // Transform empty strings to undefined for optional fields
      const transformedData = {
        ...data,
        invoiceId: data.invoiceId || undefined,
        bankAccountId: data.bankAccountId || undefined,
        chequeNumber: data.chequeNumber || undefined,
        upiReference: data.upiReference || undefined,
        notes: data.notes || undefined,
      };

      if (paymentId) {
        updateSalesPaymentMutation.mutate(transformedData);
      } else {
        createSalesPaymentMutation.mutate(transformedData);
      }
    } catch (error) {
      console.error('Payment submission error:', error);
      const message = error instanceof Error ? error.message : 'Failed to record payment. Please try again.';
      setSubmissionError(message);
      toast({ title: 'Submission Error', description: message, variant: 'destructive' });
    }
  };

  // Pre-select invoice if provided
  React.useEffect(() => {
    if (preSelectedInvoiceId && invoices) {
      const invoice = invoices.find(inv => inv.id === preSelectedInvoiceId);
      if (invoice) {
        setSelectedRetailer(invoice.retailerId);
        setSelectedInvoice(invoice);
        form.setValue("retailerId", invoice.retailerId);
        form.setValue("invoiceId", preSelectedInvoiceId);
        
        const outstandingAmount = parseFloat(invoice.udhaaarAmount || "0").toFixed(2);
        form.setValue("amount", outstandingAmount);
      }
    }
  }, [preSelectedInvoiceId, invoices, form]);

  // Populate form when editing
  React.useEffect(() => {
    if (initialData && open) {
      const formattedDate = format(new Date(initialData.paymentDate), 'yyyy-MM-dd');
      form.reset({
        invoiceId: initialData.invoiceId || "",
        retailerId: initialData.retailerId || "",
        amount: initialData.amount || "",
        paymentDate: formattedDate,
        paymentMode: initialData.paymentMode || "Cash",
        bankAccountId: initialData.bankAccountId || undefined,
        chequeNumber: initialData.chequeNumber || undefined,
        upiReference: initialData.upiReference || undefined,
        notes: initialData.notes || "",
      });
      setSelectedRetailer(initialData.retailerId);
      if (invoices) {
        const invoice = invoices.find(inv => inv.id === initialData.invoiceId);
        if (invoice) {
          setSelectedInvoice(invoice);
        }
      }
    }
  }, [initialData, open, invoices, form]);

  // Clear submission error when dialog closes
  React.useEffect(() => {
    if (!open) {
      setSubmissionError(null);
    }
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[calc(100vw-2rem)] sm:max-w-md max-h-[90vh] overflow-y-auto">
        <ErrorBoundary 
          resetKeys={[open ? 1 : 0]}
          fallback={({ error, resetError }) => (
            <div className="p-4">
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>Failed to load form</AlertTitle>
                <AlertDescription className="mt-2 space-y-2">
                  <p>An error occurred while loading the sales payment form.</p>
                  <div className="flex gap-2">
                    <Button onClick={resetError} size="sm">
                      Try Again
                    </Button>
                    <Button onClick={() => onOpenChange(false)} variant="outline" size="sm">
                      Close
                    </Button>
                  </div>
                </AlertDescription>
              </Alert>
            </div>
          )}
        >
          <DialogHeader>
            <DialogTitle>
              {isBulkEdit ? "Edit Bulk Sales Payment" : (paymentId ? "Edit Sales Payment" : "Record Sales Payment")}
            </DialogTitle>
          </DialogHeader>
          
          {isBulkEdit && (
            <>
              <Alert variant="default" className="mb-4">
                <AlertCircle className="h-4 w-4" />
                <AlertTitle>Bulk Payment Edit</AlertTitle>
                <AlertDescription>
                  You are editing a bulk payment. Changes will apply to all related payment entries. 
                  The payment will be redistributed across invoices using FIFO (First In, First Out) logic.
                </AlertDescription>
              </Alert>
              
              {bulkPaymentDetails && bulkPaymentDetails.length > 0 && (
                <div className="border rounded-lg p-4 mb-4 bg-muted/50">
                  <h4 className="font-medium text-sm mb-3">Current Allocation</h4>
                  <div className="space-y-2">
                    {bulkPaymentDetails.map((payment: any) => (
                      <div key={payment.id} className="flex justify-between items-center text-sm">
                        <div className="flex-1">
                          {payment.invoice?.invoiceNumber ? (
                            <span className="font-medium">Invoice {payment.invoice.invoiceNumber}</span>
                          ) : (
                            <span className="text-muted-foreground italic">On-Account Payment</span>
                          )}
                        </div>
                        <div className="text-right font-medium">
                          ₹{parseFloat(payment.amount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </div>
                      </div>
                    ))}
                    <Separator className="my-2" />
                    <div className="flex justify-between items-center text-sm font-semibold">
                      <span>Total</span>
                      <span>
                        ₹{bulkPaymentDetails.reduce((sum: number, p: any) => sum + parseFloat(p.amount), 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
          
          <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 sm:space-y-6">
            <FormField
              control={form.control}
              name="retailerId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Retailer *</FormLabel>
                  <FormControl>
                    <AsyncRetailerSelect
                      value={field.value}
                      onChange={(retailerId: string) => {
                        handleRetailerChange(retailerId);
                      }}
                      placeholder="Select retailer"
                      isDisabled={!!preSelectedInvoiceId || !!paymentId || isBulkEdit}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="invoiceId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Invoice {!paymentId && !isBulkEdit && "*"}</FormLabel>
                  <Select onValueChange={handleInvoiceChange} value={field.value} disabled={!!preSelectedInvoiceId || !!paymentId || isBulkEdit}>
                    <FormControl>
                      <SelectTrigger data-testid="select-payment-invoice" disabled={!!preSelectedInvoiceId || !!paymentId || isBulkEdit}>
                        <SelectValue placeholder={paymentId && !field.value ? "On Account Payment" : (isBulkEdit ? "Bulk Payment (Multiple Invoices)" : "Select invoice")} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {availableInvoices?.map((invoice) => (
                        <SelectItem key={invoice.id} value={invoice.id}>
                          {invoice.invoiceNumber} - ₹{invoice.totalAmount} 
                          {invoice.udhaaarAmount && parseFloat(invoice.udhaaarAmount) > 0 
                            ? ` (Udhaar: ₹${parseFloat(invoice.udhaaarAmount || "0").toFixed(2)})`
                            : ""
                          }
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="amount"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Amount *</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="Enter amount"
                      {...field}
                      data-testid="input-payment-amount"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="paymentDate"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Payment Date *</FormLabel>
                  <FormControl>
                    <Input
                      type="date"
                      {...field}
                      data-testid="input-payment-date"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="paymentMode"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Payment Method *</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl>
                      <SelectTrigger data-testid="select-payment-method">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="Cash">Cash</SelectItem>
                      <SelectItem value="Bank">Bank</SelectItem>
                      <SelectItem value="UPI">UPI</SelectItem>
                      <SelectItem value="Cheque">Cheque</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            {(watchedPaymentMode === "Bank" || watchedPaymentMode === "UPI") && (
              <FormField
                control={form.control}
                name="bankAccountId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Bank Account *</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger data-testid="select-bank-account">
                          <SelectValue placeholder="Select bank account" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {bankAccounts?.map((account) => (
                          <SelectItem key={account.id} value={account.id}>
                            {account.accountName} - {account.accountNumber}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}

            {watchedPaymentMode === "UPI" && (
              <FormField
                control={form.control}
                name="upiReference"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>UPI Reference</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="Enter UPI reference/transaction ID"
                        {...field}
                        data-testid="input-upi-reference"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}

            {watchedPaymentMode === "Cheque" && (
              <FormField
                control={form.control}
                name="chequeNumber"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Cheque Number *</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="Enter cheque number"
                        {...field}
                        data-testid="input-cheque-number"
                      />
                    </FormControl>
                    <FormMessage />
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
                    <Textarea
                      placeholder="Add any notes about this payment"
                      className="resize-none"
                      {...field}
                      data-testid="textarea-payment-notes"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {submissionError && (
              <Alert variant="destructive">
                <AlertDescription className="flex items-center justify-between">
                  <span>{submissionError}</span>
                  <Button variant="ghost" size="sm" onClick={() => setSubmissionError(null)}>Dismiss</Button>
                </AlertDescription>
              </Alert>
            )}

            {invoicesError && <Alert variant="destructive"><AlertDescription>Failed to load invoices: {invoicesErrorMessage?.message || 'Unknown error'}</AlertDescription></Alert>}
            {bankAccountsError && (watchedPaymentMode === 'Bank' || watchedPaymentMode === 'UPI') && (
              <Alert variant="destructive"><AlertDescription>Failed to load bank accounts: {bankAccountsErrorMessage?.message || 'Unknown error'}</AlertDescription></Alert>
            )}

            <div className="flex flex-col sm:flex-row justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                data-testid="button-cancel-payment"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={createSalesPaymentMutation.isPending || updateSalesPaymentMutation.isPending}
                data-testid="button-save-payment"
              >
                {paymentId ? (updateSalesPaymentMutation.isPending ? "Updating..." : "Update Payment") : (createSalesPaymentMutation.isPending ? "Recording..." : "Record Payment")}
              </Button>
            </div>
          </form>
        </Form>
        </ErrorBoundary>
      </DialogContent>
    </Dialog>
  );
}