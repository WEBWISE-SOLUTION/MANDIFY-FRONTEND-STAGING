import React, { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { BANK_REQUIRED_MODES } from "@/lib/constants";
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
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Alert,
  AlertDescription,
} from "@/components/ui/alert";
import { Info, AlertCircle, Loader2, AlertTriangle } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useIsMobile } from "@/hooks/use-mobile";
import { authenticatedApiRequest } from "@/lib/auth";
import { ErrorBoundary } from "@/components/error-boundary";
import { Alert as AlertComponent, AlertDescription as AlertDescriptionComponent, AlertTitle } from "@/components/ui/alert";
import { InsertVendorPayment, VendorPaymentDistributionResult, PurchaseInvoice } from "../../../shared/schema";
import { AsyncVendorSelect } from "@/components/ui/async-vendor-select";
import { format } from "date-fns";

const vendorPaymentFormSchema = z.object({
  amount: z.string().min(1, "Amount is required").refine((val) => parseFloat(val) > 0, "Amount must be greater than 0"),
  paymentMode: z.enum(['Cash', 'Bank', 'UPI', 'Cheque']),
  paymentDate: z.string().min(1, "Payment date is required"),
  bankAccountId: z.string().optional(),
  chequeNumber: z.string().optional(),
  upiReference: z.string().optional(),
  notes: z.string().optional(),
}).superRefine((data, ctx) => {
  if (BANK_REQUIRED_MODES.includes(data.paymentMode as any) && !data.bankAccountId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Bank account is required for Bank Transfer",
      path: ['bankAccountId'],
    });
  }
  if (data.paymentMode === 'Cheque' && !data.chequeNumber) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Cheque number is required",
      path: ['chequeNumber'],
    });
  }
  if (data.paymentMode === 'UPI' && !data.upiReference) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "UPI reference is required",
      path: ['upiReference'],
    });
  }
});

type VendorPaymentFormData = z.infer<typeof vendorPaymentFormSchema>;

interface VendorPaymentFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vendorId: string | undefined;
  vendorName?: string;
  paymentId?: string;
  initialData?: any;
  isBulkEdit?: boolean;
  bulkPaymentLinkId?: string;
}

export default function VendorPaymentForm({ open, onOpenChange, vendorId, vendorName, paymentId, initialData, isBulkEdit, bulkPaymentLinkId }: VendorPaymentFormProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();
  
  const [outstandingInvoices, setOutstandingInvoices] = useState<PurchaseInvoice[]>([]);
  const [distributionPreview, setDistributionPreview] = useState<Array<{ invoice: PurchaseInvoice; allocatedAmount: number }>>([]);
  const [showPreview, setShowPreview] = useState(false);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [distributionError, setDistributionError] = useState<string | null>(null);
  const [tierTwoAllocation, setTierTwoAllocation] = useState(0);
  const [tierThreeAllocation, setTierThreeAllocation] = useState(0);
  
  // State management for selected vendor
  const [selectedVendorId, setSelectedVendorId] = useState<string>('');
  const [selectedVendorName, setSelectedVendorName] = useState<string>('');

  const today = new Date().toISOString().split('T')[0];

  // Fetch bulk payment distribution when in bulk edit mode
  const { data: bulkPaymentDetails } = useQuery<any[]>({
    queryKey: ["/api/payments", { paymentLinkId: bulkPaymentLinkId }],
    queryFn: async () => {
      if (!bulkPaymentLinkId) return [];
      const response = await authenticatedApiRequest('GET', `/api/payments?paymentLinkId=${bulkPaymentLinkId}&includeDetails=true`);
      return response.json();
    },
    enabled: !!bulkPaymentLinkId && isBulkEdit && open,
  });
  
  const form = useForm<VendorPaymentFormData>({
    resolver: zodResolver(vendorPaymentFormSchema),
    defaultValues: {
      amount: "",
      paymentMode: 'Cash',
      paymentDate: today,
      bankAccountId: "",
      chequeNumber: "",
      upiReference: "",
      notes: "",
    },
  });

  const paymentMode = form.watch('paymentMode');
  const amount = form.watch('amount');

  // Compute the effective vendor ID
  const effectiveVendorId = vendorId || selectedVendorId;

  // Form population effect for edit mode
  useEffect(() => {
    if (initialData && open && paymentId) {
      const formattedPaymentDate = format(new Date(initialData.paymentDate), 'yyyy-MM-dd');
      form.reset({
        amount: initialData.amount,
        paymentMode: initialData.paymentMode,
        paymentDate: formattedPaymentDate,
        bankAccountId: initialData.bankAccountId || "",
        chequeNumber: initialData.chequeNumber || "",
        upiReference: initialData.upiReference || "",
        notes: initialData.notes || "",
      });
      // Derive selected vendor from vendorId prop first, then fall back to initialData.vendor
      if (vendorId) {
        setSelectedVendorId(vendorId);
      } else if (initialData.vendor?.id) {
        setSelectedVendorId(initialData.vendor.id);
      }
      // Prefer vendorName prop, fall back to initialData.vendor.name
      setSelectedVendorName(vendorName || initialData.vendor?.name || "");
    }
  }, [initialData, open, form, paymentId, vendorId, vendorName]);

  // Fetch outstanding invoices
  const { data: invoicesData, isLoading: invoicesLoading, isError: invoicesError, error: invoicesErrorMessage } = useQuery({
    queryKey: ["/api/vendors", effectiveVendorId, "outstanding-invoices"],
    queryFn: async () => {
      const response = await authenticatedApiRequest("GET", `/api/vendors/${effectiveVendorId}/outstanding-invoices`);
      return response.json();
    },
    enabled: open && !!effectiveVendorId,
  });

  // Fetch vendor details for balance calculation
  const { data: vendorDetails } = useQuery({
    queryKey: ["/api/vendors", effectiveVendorId],
    queryFn: async () => {
      const response = await authenticatedApiRequest("GET", `/api/vendors/${effectiveVendorId}`);
      return response.json();
    },
    enabled: open && !!effectiveVendorId,
  });

  // Fetch bank accounts
  const { data: bankAccountsData, isError: bankAccountsError, error: bankAccountsErrorMessage } = useQuery({
    queryKey: ["/api/bank-accounts"],
    queryFn: async () => {
      const response = await authenticatedApiRequest("GET", "/api/bank-accounts");
      return response.json();
    },
    enabled: open,
  });

  // Update outstanding invoices when data changes
  useEffect(() => {
    if (invoicesData) {
      setOutstandingInvoices(invoicesData);
    }
  }, [invoicesData]);

  // Calculate distribution preview with tier-wise allocation
  useEffect(() => {
    try {
      setDistributionError(null);
      setTierTwoAllocation(0);
      setTierThreeAllocation(0);
      
      const paymentAmount = parseFloat(amount || '0');
      
      if (isNaN(paymentAmount)) {
        throw new Error('Invalid payment amount');
      }
      
      if (paymentAmount > 0) {
        if (outstandingInvoices.length > 0) {
          // Tier 1: Distribute to outstanding invoices (FIFO)
          let remainingAmount = paymentAmount;
          const preview: Array<{ invoice: PurchaseInvoice; allocatedAmount: number }> = [];
          
          for (const invoice of outstandingInvoices) {
            if (remainingAmount <= 0) break;
            
            const invoiceBalance = parseFloat(invoice.balanceAmount);
            if (isNaN(invoiceBalance)) {
              throw new Error(`Invalid balance amount for invoice ${invoice.id}`);
            }
            const allocation = Math.min(remainingAmount, invoiceBalance);
            
            preview.push({
              invoice,
              allocatedAmount: allocation
            });
            
            remainingAmount -= allocation;
          }
          
          setDistributionPreview(preview);
          
          // Calculate Tier 2 and Tier 3 if there's remaining amount
          if (remainingAmount > 0 && vendorDetails) {
            const totalInvoiceBalances = outstandingInvoices.reduce(
              (sum, inv) => sum + parseFloat(inv.balanceAmount),
              0
            );
            const standaloneBalance = Math.max(
              0,
              parseFloat(vendorDetails.balance || "0") - totalInvoiceBalances
            );
            
            const tier2 = Math.min(remainingAmount, standaloneBalance);
            const tier3 = Math.max(0, remainingAmount - tier2);
            
            setTierTwoAllocation(tier2);
            setTierThreeAllocation(tier3);
          }
          
          setShowPreview(true);
        } else {
          // No outstanding invoices - directly to Tier 2/3
          setDistributionPreview([]);
          
          if (vendorDetails) {
            const standaloneBalance = Math.max(0, parseFloat(vendorDetails.balance || "0"));
            
            if (standaloneBalance > 0) {
              const tier2 = Math.min(paymentAmount, standaloneBalance);
              const tier3 = Math.max(0, paymentAmount - tier2);
              
              setTierTwoAllocation(tier2);
              setTierThreeAllocation(tier3);
            } else {
              // Negative or zero balance - entire payment goes to Tier 3
              setTierTwoAllocation(0);
              setTierThreeAllocation(paymentAmount);
            }
          }
          
          setShowPreview(true);
        }
      } else {
        setShowPreview(false);
        setDistributionPreview([]);
      }
    } catch (error) {
      console.error('Distribution calculation error:', error);
      setDistributionError('Error calculating payment distribution');
      setShowPreview(false);
    }
  }, [amount, outstandingInvoices, vendorDetails]);

  // Reset form and preview state when modal is closed
  useEffect(() => {
    if (!open) {
      try {
        setSubmissionError(null);
        setDistributionError(null);
        setTierTwoAllocation(0);
        setTierThreeAllocation(0);
        
        // In create mode, reset form with default values
        if (!paymentId) {
          form.reset({
            amount: "",
            paymentMode: 'Cash',
            paymentDate: new Date().toISOString().split('T')[0],
            bankAccountId: "",
            chequeNumber: "",
            upiReference: "",
            notes: "",
          });
        } else {
          // In edit mode, call reset without defaults so re-open can re-populate from initialData
          form.reset();
        }
        
        setOutstandingInvoices([]);
        setDistributionPreview([]);
        setShowPreview(false);
        
        // Only reset selected vendor state when no vendorId prop and not in edit mode
        if (!vendorId && !paymentId) {
          setSelectedVendorId('');
          setSelectedVendorName('');
        }
      } catch (error) {
        console.error('Error resetting form:', error);
      }
    }
  }, [open, form, paymentId, vendorId]);

  // Update payment mutation
  const updatePaymentMutation = useMutation({
    mutationFn: async (data: VendorPaymentFormData) => {
      // Determine endpoint based on whether it's a bulk edit
      const endpoint = isBulkEdit && bulkPaymentLinkId
        ? `/api/payments/bulk/${bulkPaymentLinkId}`
        : `/api/payments/${paymentId}`;
      
      // For bulk edits, only send editable fields (not vendorId)
      const payload: InsertVendorPayment | Partial<InsertVendorPayment> = isBulkEdit
        ? {
            amount: data.amount,
            paymentMode: data.paymentMode,
            paymentDate: new Date(data.paymentDate),
            bankAccountId: data.bankAccountId || undefined,
            chequeNumber: data.chequeNumber || undefined,
            upiReference: data.upiReference || undefined,
            notes: data.notes || undefined,
          }
        : {
            vendorId: effectiveVendorId,
            amount: data.amount,
            paymentMode: data.paymentMode,
            paymentDate: new Date(data.paymentDate),
            bankAccountId: data.bankAccountId || undefined,
            chequeNumber: data.chequeNumber || undefined,
            upiReference: data.upiReference || undefined,
            notes: data.notes || undefined,
          };
      
      const response = await authenticatedApiRequest("PUT", endpoint, payload);
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: "Payment Updated",
        description: "Payment has been updated successfully",
      });
      
      // Invalidate queries
      queryClient.invalidateQueries({ queryKey: ["/api/vendors"] });
      queryClient.invalidateQueries({ queryKey: ["/api/vendors/stats"] });
      queryClient.invalidateQueries({ queryKey: ["/api/purchase-invoices"] });
      queryClient.invalidateQueries({ queryKey: ["/api/payments"] });
      queryClient.invalidateQueries({ queryKey: ["/api/purchase-payments"] });
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/kpis"] });
      queryClient.invalidateQueries({ queryKey: ["/api/vendors", effectiveVendorId, "outstanding-invoices"] });
      
      onOpenChange(false);
      form.reset();
    },
    onError: (error) => {
      const errorMessage = error instanceof Error ? error.message : "Failed to update payment";
      
      // Check if this is a utilization-related error
      const isUtilizationError = errorMessage.includes('utilized') || errorMessage.includes('advance payment');
      
      // Map known validation errors to user-friendly messages
      let displayMessage = errorMessage;
      let displayTitle = "Error";
      
      if (isUtilizationError) {
        displayTitle = "Cannot Update Payment";
        displayMessage = errorMessage;
      } else if (errorMessage.includes("insufficient cash balance")) {
        displayMessage = "Insufficient cash balance to process this payment";
      } else if (errorMessage.includes("insufficient bank balance")) {
        displayMessage = "Insufficient bank balance to process this payment";
      } else if (errorMessage.includes("usage limit") || errorMessage.includes("exceeds limit")) {
        displayMessage = "Payment would exceed the bank account usage limit";
      }
      
      console.error('Payment update error:', error);
      toast({
        title: displayTitle,
        description: displayMessage,
        variant: "destructive",
      });
    },
  });

  // Create payment mutation
  const mutation = useMutation({
    mutationFn: async (data: VendorPaymentFormData): Promise<VendorPaymentDistributionResult> => {
      const payload: InsertVendorPayment = {
        vendorId: effectiveVendorId,
        amount: data.amount,
        paymentMode: data.paymentMode,
        paymentDate: new Date(data.paymentDate),
        bankAccountId: data.bankAccountId || undefined,
        chequeNumber: data.chequeNumber || undefined,
        upiReference: data.upiReference || undefined,
        notes: data.notes || undefined,
      };
      
      const response = await authenticatedApiRequest("POST", `/api/vendors/${effectiveVendorId}/payments`, payload);
      return response.json();
    },
    onSuccess: (result) => {
      setSubmissionError(null);
      setDistributionError(null);
      
      // Build tier breakdown message
      const messageParts: string[] = [];
      if (result.appliedToInvoices && parseFloat(result.appliedToInvoices) > 0) {
        messageParts.push(`₹${parseFloat(result.appliedToInvoices).toFixed(2)} applied to ${result.invoicesUpdated.length} invoice(s)`);
      }
      if (result.appliedToBalance && parseFloat(result.appliedToBalance) > 0) {
        messageParts.push(`₹${parseFloat(result.appliedToBalance).toFixed(2)} applied to vendor balance`);
      }
      if (result.appliedOnAccount && parseFloat(result.appliedOnAccount) > 0) {
        messageParts.push(`₹${parseFloat(result.appliedOnAccount).toFixed(2)} recorded as advance payment`);
      }
      
      const description = messageParts.length > 0 
        ? messageParts.join(", ")
        : `Payment of ₹${result.totalAmount} recorded successfully`;
      
      toast({
        title: "Payment Recorded",
        description,
      });
      
      // Invalidate queries
      queryClient.invalidateQueries({ queryKey: ["/api/vendors"] });
      queryClient.invalidateQueries({ queryKey: ["/api/vendors/stats"] });
      queryClient.invalidateQueries({ queryKey: ["/api/purchase-invoices"] });
      queryClient.invalidateQueries({ queryKey: ["/api/payments"] });
      queryClient.invalidateQueries({ queryKey: ["/api/purchase-payments"] });
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/kpis"] });
      // Invalidate outstanding invoices for the selected vendor
      queryClient.invalidateQueries({ queryKey: ["/api/vendors", effectiveVendorId, "outstanding-invoices"] });
      
      onOpenChange(false);
      form.reset();
    },
    onError: (error) => {
      const errorMessage = error instanceof Error ? error.message : "Failed to record payment";
      
      // Map known validation errors to user-friendly messages
      let displayMessage = errorMessage;
      if (errorMessage.includes("insufficient cash balance")) {
        displayMessage = "Insufficient cash balance to process this payment";
      } else if (errorMessage.includes("insufficient bank balance")) {
        displayMessage = "Insufficient bank balance to process this payment";
      } else if (errorMessage.includes("usage limit") || errorMessage.includes("exceeds limit")) {
        displayMessage = "Payment would exceed the bank account usage limit";
      }
      
      setSubmissionError(displayMessage);
      console.error('Payment submission error:', error);
      toast({
        title: "Error",
        description: displayMessage,
        variant: "destructive",
      });
    },
  });

  const onSubmit = async (data: VendorPaymentFormData) => {
    try {
      setSubmissionError(null);
      
      // Validate vendor selection
      if (!effectiveVendorId) {
        throw new Error('Please select a vendor');
      }
      
      // Validate payment amount
      const paymentAmount = parseFloat(data.amount);
      if (isNaN(paymentAmount) || paymentAmount <= 0) {
        throw new Error('Invalid payment amount');
      }
      
      // No longer blocking submission when no outstanding invoices exist
      // (on-account payments are now supported)
      
      // Validate payment mode specific fields
      if (data.paymentMode === 'Bank' && !data.bankAccountId) {
        throw new Error('Bank account is required for bank transfers');
      }
      if (data.paymentMode === 'Cheque' && !data.chequeNumber) {
        throw new Error('Cheque number is required');
      }
      if (data.paymentMode === 'UPI' && !data.upiReference) {
        throw new Error('UPI reference is required');
      }
      
      // Use update mutation for edit mode, create mutation for create mode
      if (paymentId) {
        const transformedData = {
          ...data,
          amount: data.amount,
          paymentMode: data.paymentMode,
          paymentDate: data.paymentDate,
          bankAccountId: data.bankAccountId || undefined,
          chequeNumber: data.chequeNumber || undefined,
          upiReference: data.upiReference || undefined,
          notes: data.notes || undefined,
        };
        updatePaymentMutation.mutate(transformedData);
      } else {
        mutation.mutate(data);
      }
    } catch (error) {
      console.error('Payment submission error:', error);
      setSubmissionError(error instanceof Error ? error.message : 'An unexpected error occurred');
      toast({
        title: "Submission Error",
        description: error instanceof Error ? error.message : "Failed to record payment. Please try again.",
        variant: "destructive",
      });
    }
  };

  const totalOutstanding = outstandingInvoices.reduce((sum, invoice) => sum + parseFloat(invoice.balanceAmount), 0);
  const paymentAmount = parseFloat(amount || '0');
  const totalDistributed = distributionPreview.reduce((sum, item) => sum + item.allocatedAmount, 0);
  const remainingAmount = Math.max(0, paymentAmount - totalDistributed);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[calc(100vw-2rem)] sm:max-w-2xl lg:max-w-3xl max-h-[90vh] overflow-y-auto">
        <ErrorBoundary 
          resetKeys={[open ? 1 : 0, effectiveVendorId || '']}
          fallback={({ error, resetError }) => (
            <div className="p-4">
              <AlertComponent variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>Failed to load form</AlertTitle>
                <AlertDescriptionComponent className="mt-2 space-y-2">
                  <p>An error occurred while loading the vendor payment form.</p>
                  <div className="flex gap-2">
                    <Button onClick={resetError} size="sm">
                      Try Again
                    </Button>
                    <Button onClick={() => onOpenChange(false)} variant="outline" size="sm">
                      Close
                    </Button>
                  </div>
                </AlertDescriptionComponent>
              </AlertComponent>
            </div>
          )}
        >
          <DialogHeader>
            <DialogTitle>
              {isBulkEdit ? "Edit Bulk Purchase Payment" : (paymentId ? "Edit Purchase Payment" : "Record Payment")} - {vendorName || selectedVendorName || 'Vendor'}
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

          {/* Vendor selector when vendorId is not provided */}
          {!vendorId && (
            <>
              <div className="space-y-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium text-gray-700">
                    Select Vendor *
                  </label>
                  <AsyncVendorSelect
                    value={selectedVendorId}
                    onChange={(vendorId: string) => {
                      setSelectedVendorId(vendorId);
                      // The vendor name will be set by the component's internal state
                      // We can get the vendor details from the query cache if needed
                      setSelectedVendorName(''); // Will be updated by the component
                      // Clear invoices and preview state on entity change
                      setOutstandingInvoices([]);
                      setDistributionPreview([]);
                      setShowPreview(false);
                    }}
                    placeholder="Select a vendor"
                    isDisabled={!!paymentId || isBulkEdit}
                  />
                </div>
              </div>
              <Separator />
            </>
          )}

          {/* Conditionally render the main form fields */}
          {effectiveVendorId ? (
            <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
              <FormField
                control={form.control}
                name="amount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Payment Amount *</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        step="0.01"
                        placeholder="Enter amount"
                        {...field}
                        data-testid="input-vendor-payment-amount"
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
                    <FormLabel>Payment Mode *</FormLabel>
                    <Select onValueChange={field.onChange} defaultValue={field.value}>
                      <FormControl>
                        <SelectTrigger data-testid="select-vendor-payment-mode">
                          <SelectValue placeholder="Select payment mode" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="Cash">Cash</SelectItem>
                        <SelectItem value="Bank">Bank Transfer</SelectItem>
                        <SelectItem value="UPI">UPI</SelectItem>
                        <SelectItem value="Cheque">Cheque</SelectItem>
                      </SelectContent>
                    </Select>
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
                        data-testid="input-vendor-payment-date"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {BANK_REQUIRED_MODES.includes(paymentMode as any) && (
                <FormField
                  control={form.control}
                  name="bankAccountId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Bank Account *</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger data-testid="select-vendor-payment-bank">
                            <SelectValue placeholder="Select bank account" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {bankAccountsData?.map((account: any) => (
                            <SelectItem key={account.id} value={account.id}>
                              {account.bankName} - {account.name} - {account.accountNumber}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}

              {paymentMode === 'Cheque' && (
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
                          data-testid="input-vendor-payment-cheque"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}

              {paymentMode === 'UPI' && (
                <FormField
                  control={form.control}
                  name="upiReference"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>UPI Reference *</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="Enter UPI transaction ID"
                          {...field}
                          data-testid="input-vendor-payment-upi"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
            </div>

            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Notes</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder="Enter any additional notes"
                      className="min-h-[80px]"
                      {...field}
                      data-testid="textarea-vendor-payment-notes"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* Distribution Preview */}
            {invoicesLoading ? (
              <Card>
                <CardContent className="flex items-center justify-center py-6">
                  <Loader2 className="h-6 w-6 animate-spin mr-2" />
                  <span>Loading outstanding invoices...</span>
                </CardContent>
              </Card>
            ) : showPreview && distributionPreview.length > 0 ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base sm:text-lg">Payment Distribution Preview</CardTitle>
                  <p className="text-sm text-muted-foreground">
                    This payment will be distributed across the following invoices (FIFO)
                  </p>
                </CardHeader>
                <CardContent>
                  {isMobile ? (
                    <div className="space-y-2">
                      {distributionPreview.map((item, index) => (
                        <Card key={index}>
                          <CardContent className="p-3">
                            <div className="font-medium">{item.invoice.invoiceNumber}</div>
                            <div className="text-sm text-muted-foreground">{new Date(item.invoice.invoiceDate).toLocaleDateString()}</div>
                            <div className="flex justify-between mt-2">
                              <span className="text-sm">Balance:</span>
                              <span className="font-medium">₹{parseFloat(item.invoice.balanceAmount).toFixed(2)}</span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-sm">Allocated:</span>
                              <span className="font-medium text-green-600">₹{item.allocatedAmount.toFixed(2)}</span>
                            </div>
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="text-xs sm:text-sm">Invoice Number</TableHead>
                            <TableHead className="text-xs sm:text-sm">Invoice Date</TableHead>
                            <TableHead className="text-right text-xs sm:text-sm">Balance</TableHead>
                            <TableHead className="text-right text-xs sm:text-sm">Allocated Amount</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {distributionPreview.map((item, index) => (
                            <TableRow key={index}>
                              <TableCell className="font-medium text-xs sm:text-sm">
                                {item.invoice.invoiceNumber}
                              </TableCell>
                              <TableCell className="text-xs sm:text-sm">
                                {new Date(item.invoice.invoiceDate).toLocaleDateString()}
                              </TableCell>
                              <TableCell className="text-right text-xs sm:text-sm">
                                ₹{parseFloat(item.invoice.balanceAmount).toFixed(2)}
                              </TableCell>
                              <TableCell className="text-right text-xs sm:text-sm">
                                ₹{item.allocatedAmount.toFixed(2)}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                  
                  <div className="mt-4 space-y-2 text-xs sm:text-sm">
                    <div className="flex justify-between font-medium text-blue-600">
                      <span>Applied to Invoices (Tier 1):</span>
                      <span>₹{totalDistributed.toFixed(2)}</span>
                    </div>
                    {tierTwoAllocation > 0 && (
                      <div className="flex justify-between font-medium text-orange-600">
                        <span>Applied to Balance (Tier 2):</span>
                        <span>₹{tierTwoAllocation.toFixed(2)}</span>
                      </div>
                    )}
                    {tierThreeAllocation > 0 && (
                      <div className="flex justify-between font-medium text-green-600">
                        <span>Applied on Account (Tier 3):</span>
                        <span>₹{tierThreeAllocation.toFixed(2)}</span>
                      </div>
                    )}
                    <Separator />
                    <div className="flex justify-between font-semibold">
                      <span>Total Payment:</span>
                      <span>₹{paymentAmount.toFixed(2)}</span>
                    </div>
                  </div>

                  {tierTwoAllocation > 0 && (
                    <Alert className="mt-4 border-orange-200 bg-orange-50">
                      <Info className="h-4 w-4 text-orange-600" />
                      <AlertDescription className="text-orange-800">
                        <strong>Tier 2:</strong> ₹{tierTwoAllocation.toFixed(2)} will be applied to standalone vendor balance (balance not linked to specific invoices).
                      </AlertDescription>
                    </Alert>
                  )}

                  {tierThreeAllocation > 0 && (
                    <Alert className="mt-4 border-green-200 bg-green-50">
                      <Info className="h-4 w-4 text-green-600" />
                      <AlertDescription className="text-green-800">
                        <strong>Tier 3:</strong> ₹{tierThreeAllocation.toFixed(2)} will be recorded as advance payment (on account).
                      </AlertDescription>
                    </Alert>
                  )}

                  <div className="mt-4 p-3 bg-blue-50 border border-blue-200 rounded-md">
                    <p className="text-xs text-blue-800">
                      <Info className="h-3 w-3 inline mr-1" />
                      Payment is allocated in order: (1) Outstanding invoices, (2) Standalone balance, (3) Advance payment
                    </p>
                  </div>
                </CardContent>
              </Card>
            ) : showPreview && outstandingInvoices.length === 0 && paymentAmount > 0 ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base sm:text-lg">On-Account Payment Preview</CardTitle>
                  <p className="text-sm text-muted-foreground">
                    No outstanding invoices - payment will be applied to balance or recorded as advance
                  </p>
                </CardHeader>
                <CardContent>
                  <div className="space-y-3">
                    <div className="flex justify-between text-sm">
                      <span>Payment Amount:</span>
                      <span className="font-semibold">₹{paymentAmount.toFixed(2)}</span>
                    </div>

                    {tierTwoAllocation > 0 && (
                      <>
                        <Separator />
                        <div className="flex justify-between text-sm font-medium text-orange-600">
                          <span>Applied to Balance (Tier 2):</span>
                          <span>₹{tierTwoAllocation.toFixed(2)}</span>
                        </div>
                        <Alert className="border-orange-200 bg-orange-50">
                          <Info className="h-4 w-4 text-orange-600" />
                          <AlertDescription className="text-orange-800 text-xs">
                            This amount will be applied to reduce the standalone vendor balance.
                          </AlertDescription>
                        </Alert>
                      </>
                    )}

                    {tierThreeAllocation > 0 && (
                      <>
                        {tierTwoAllocation > 0 && <Separator />}
                        <div className="flex justify-between text-sm font-medium text-green-600">
                          <span>Applied on Account (Tier 3):</span>
                          <span>₹{tierThreeAllocation.toFixed(2)}</span>
                        </div>
                        <Alert className="border-green-200 bg-green-50">
                          <Info className="h-4 w-4 text-green-600" />
                          <AlertDescription className="text-green-800 text-xs">
                            This amount will be recorded as an advance payment (creates negative vendor balance).
                          </AlertDescription>
                        </Alert>
                      </>
                    )}

                    {vendorDetails && (
                      <>
                        <Separator />
                        <div className="p-3 bg-gray-50 rounded-md space-y-2">
                          <div className="flex justify-between text-xs">
                            <span className="text-muted-foreground">Current Vendor Balance:</span>
                            <span className="font-medium">₹{parseFloat(vendorDetails.balance || "0").toFixed(2)}</span>
                          </div>
                          <div className="flex justify-between text-xs">
                            <span className="text-muted-foreground">Projected Balance After Payment:</span>
                            <span className="font-medium">{(parseFloat(vendorDetails.balance || "0") - paymentAmount).toFixed(2) === "-0.00" ? "₹0.00" : `₹${(parseFloat(vendorDetails.balance || "0") - paymentAmount).toFixed(2)}`}</span>
                          </div>
                        </div>
                      </>
                    )}

                    <div className="mt-4 p-3 bg-blue-50 border border-blue-200 rounded-md">
                      <p className="text-xs text-blue-800">
                        <Info className="h-3 w-3 inline mr-1" />
                        Payment is allocated in order: (1) Outstanding invoices, (2) Standalone balance, (3) Advance payment
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ) : outstandingInvoices.length === 0 && !invoicesLoading ? (
              <Alert>
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>
                  No outstanding invoices for this vendor. Payment will be recorded as on-account.
                </AlertDescription>
              </Alert>
            ) : null}

            {submissionError && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescriptionComponent>
                  {submissionError}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="ml-2 h-auto p-0 text-destructive hover:text-destructive"
                    onClick={() => setSubmissionError(null)}
                  >
                    Dismiss
                  </Button>
                </AlertDescriptionComponent>
              </Alert>
            )}

            {distributionError && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertDescriptionComponent>
                  {distributionError}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="ml-2 h-auto p-0 text-destructive hover:text-destructive"
                    onClick={() => setDistributionError(null)}
                  >
                    Dismiss
                  </Button>
                </AlertDescriptionComponent>
              </Alert>
            )}

            {invoicesError && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>
                  Failed to load outstanding invoices: {invoicesErrorMessage?.message || 'Unknown error'}
                </AlertDescription>
              </Alert>
            )}

            {bankAccountsError && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>
                  Failed to load bank accounts: {bankAccountsErrorMessage?.message || 'Unknown error'}
                </AlertDescription>
              </Alert>
            )}

            <div className="flex flex-col sm:flex-row justify-end gap-2 sm:gap-3 pt-4 border-t border-border">
              <Button 
                type="button" 
                variant="outline" 
                onClick={() => onOpenChange(false)}
                data-testid="button-cancel-vendor-payment"
              >
                Cancel
              </Button>
              <Button 
                type="submit" 
                disabled={mutation.isPending || updatePaymentMutation.isPending || invoicesLoading}
                data-testid="button-record-vendor-payment"
              >
                {paymentId ? (
                  updatePaymentMutation.isPending ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Updating...
                    </>
                  ) : (
                    "Update Payment"
                  )
                ) : (
                  mutation.isPending ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Recording...
                    </>
                  ) : (
                    "Record Payment"
                  )
                )}
              </Button>
            </div>
          </form>
        </Form>
          ) : (
            !vendorId && (
              <Alert>
                <Info className="h-4 w-4" />
                <AlertDescription>
                  Please select a vendor to continue
                </AlertDescription>
              </Alert>
            )
          )}
        </ErrorBoundary>
      </DialogContent>
    </Dialog>
  );
}