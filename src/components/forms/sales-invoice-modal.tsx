import React, { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useOptimisticMutation,
  optimisticCreate,
  optimisticUpdate,
} from "@/hooks/use-optimistic-mutation";
import { useForm, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { MobileDrawerModal } from "@/components/ui/mobile-drawer-modal";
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
import { AsyncRetailerSelect } from "@/components/ui/async-retailer-select";
import { AsyncItemSelect } from "@/components/ui/async-item-select";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Separator } from "@/components/ui/separator";
import { toast } from "@/hooks/use-toast";
import { authenticatedApiRequest } from "@/lib/auth";
import { useItemMetadata } from "@/hooks/use-item-metadata";
import { useRetailerMetadata } from "@/hooks/use-retailer-metadata";
import { useVendorMetadata } from "@/hooks/use-vendor-metadata";
import { logFormError, logCalculationError } from "@/lib/error-logger";
import { buildPaginationParams } from "@/lib/pagination";
import { Plus, Minus, Package, IndianRupee } from "lucide-react";
import { format } from "date-fns";
import { PaginatedResult, INVOICE_STATUS, type InvoiceStatus } from "../../../shared/schema";

// Define Zod schemas
const salesInvoiceSchema = z.object({
  retailerId: z.string().min(1, "Retailer is required"),
  invoiceDate: z.string().min(1, "Invoice date is required"),
  totalAmount: z.number().min(0, "Total amount must be non-negative"),
  paidAmount: z.number().min(0, "Paid amount must be non-negative"),
  balanceAmount: z.number().min(0, "Balance amount must be non-negative"),
  status: z.enum([INVOICE_STATUS.UNPAID, INVOICE_STATUS.PARTIALLY_PAID, INVOICE_STATUS.PAID]),
  notes: z.string().optional(),
  paymentMode: z.enum(["Cash", "Bank", "UPI", "Cheque"]).optional(),
  bankAccountId: z.string().optional(),
  chequeNumber: z.string().optional(),
  upiReference: z.string().optional(),
}).refine((data) => {
  // If paidAmount > 0, paymentMode is required
  if (data.paidAmount > 0 && !data.paymentMode) {
    return false;
  }
  return true;
}, {
  message: "Payment mode is required when paid amount is entered",
  path: ["paymentMode"],
}).refine((data) => {
  // If paymentMode is Bank, bankAccountId is required
  if (data.paymentMode === 'Bank' && !data.bankAccountId) {
    return false;
  }
  return true;
}, {
  message: "Bank account is required for Bank payment mode",
  path: ["bankAccountId"],
}).refine((data) => {
  // If paymentMode is UPI, bankAccountId is required
  if (data.paymentMode === 'UPI' && !data.bankAccountId) {
    return false;
  }
  return true;
}, {
  message: "Bank account is required for UPI payment mode",
  path: ["bankAccountId"],
}).refine((data) => {
  // If paymentMode is UPI, upiReference is required
  if (data.paymentMode === 'UPI' && !data.upiReference) {
    return false;
  }
  return true;
}, {
  message: "UPI reference is required for UPI payment mode",
  path: ["upiReference"],
}).refine((data) => {
  // If paymentMode is Cheque, chequeNumber is required
  if (data.paymentMode === 'Cheque' && !data.chequeNumber) {
    return false;
  }
  return true;
}, {
  message: "Cheque number is required for Cheque payment mode",
  path: ["chequeNumber"],
});

const salesInvoiceItemSchema = z.object({
  itemId: z.string().min(1, "Item is required"),
  weight: z.number().min(0, "Weight must be non-negative"),
  crates: z.number().min(0, "Crates must be non-negative"),
  boxes: z.number().min(0, "Boxes must be non-negative"),
  rate: z.number().min(0, "Rate must be non-negative"),
  // amount field removed - it's derived from rate * quantity
});

const crateTransactionSchema = z
  .object({
    enabled: z.boolean().default(false),
    quantity: z.number().min(1, "Quantity must be at least 1").optional(),
  })
  .refine((data) => !data.enabled || data.quantity, {
    message: "Quantity is required when crate transaction is enabled",
    path: ["quantity"],
  });

const invoiceFormSchema = z.object({
  invoice: salesInvoiceSchema,
  items: z
    .array(salesInvoiceItemSchema)
    .min(1, "At least one item is required"),
  crateTransaction: crateTransactionSchema.optional(),
}).refine((data) => {
  // Validate paid amount doesn't exceed calculated total
  // This validation runs at form level where we have access to items
  if (data.invoice.paidAmount <= 0) return true;
  
  // Calculate total from items (same logic as calculateTotalAmount)
  const total = data.items.reduce((sum, item) => {
    const rate = Number(item.rate) || 0;
    // Get quantity based on item unit (simplified - assumes weight for now)
    const quantity = Number(item.weight) || Number(item.boxes) || Number(item.crates) || 0;
    return sum + (rate * quantity);
  }, 0);
  
  return data.invoice.paidAmount <= total;
}, {
  message: "Paid amount cannot exceed invoice total amount",
  path: ["invoice", "paidAmount"],
});

type InvoiceFormData = z.infer<typeof invoiceFormSchema>;

// Component props interface
interface SalesInvoiceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingInvoice?: any;
}

export default function SalesInvoiceModal({
  open,
  onOpenChange,
  editingInvoice,
}: SalesInvoiceModalProps) {
  const queryClient = useQueryClient();
  const [showSuccessAnimation, setShowSuccessAnimation] = React.useState(false);

  // Initialize form
  const form = useForm<InvoiceFormData>({
    mode: "onChange",
    resolver: zodResolver(invoiceFormSchema),
    defaultValues: {
      invoice: {
        retailerId: "",
        invoiceDate: format(new Date(), "yyyy-MM-dd"),
        totalAmount: 0,
        paidAmount: 0,
        balanceAmount: 0,
        status: INVOICE_STATUS.UNPAID,
        notes: "",
        paymentMode: "Cash",
        bankAccountId: undefined,
        chequeNumber: undefined,
        upiReference: undefined,
      },
      items: [
        {
          itemId: "",
          weight: 0,
          crates: 0,
          boxes: 0,
          rate: 0,
        },
      ],
      crateTransaction: {
        enabled: false,
        quantity: undefined,
      },
    },
  });

  // Setup useFieldArray for items
  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "items",
  });

  // useEffect for form population in edit mode
  useEffect(() => {
    if (open && editingInvoice) {
      // Normalize legacy status values to current INVOICE_STATUS constants
      // Legacy values: "Pending" -> "Unpaid", "Partial" -> "Partially Paid"
      // Note: Backend should have already migrated these values, but this provides defense-in-depth
      const normalizeStatus = (status: string | undefined): InvoiceStatus => {
        if (!status) return INVOICE_STATUS.UNPAID;
        // Map legacy status strings to new constants
        const statusMap: Record<string, InvoiceStatus> = {
          "Pending": INVOICE_STATUS.UNPAID,
          "Partial": INVOICE_STATUS.PARTIALLY_PAID,
          "Paid": INVOICE_STATUS.PAID,
          // Also accept new values as-is
          [INVOICE_STATUS.UNPAID]: INVOICE_STATUS.UNPAID,
          [INVOICE_STATUS.PARTIALLY_PAID]: INVOICE_STATUS.PARTIALLY_PAID,
          [INVOICE_STATUS.PAID]: INVOICE_STATUS.PAID,
        };
        return statusMap[status] || INVOICE_STATUS.UNPAID;
      };

      // Populate form with editingInvoice data
      // Support both plural crateTransactions and singular crateTransaction (legacy)
      const existingCrate = (editingInvoice as any).crateTransactions?.[0] || (editingInvoice as any).crateTransaction;
      
      form.reset({
        invoice: {
          retailerId: editingInvoice.retailerId || "",
          invoiceDate: editingInvoice.invoiceDate
            ? format(new Date(editingInvoice.invoiceDate), "yyyy-MM-dd")
            : format(new Date(), "yyyy-MM-dd"),
          totalAmount: Number(editingInvoice.totalAmount) || 0,
          paidAmount: Number(editingInvoice.paidAmount) || 0,
          balanceAmount: Number(editingInvoice.balanceAmount) || 0,
          status: normalizeStatus(editingInvoice.status),
          notes: editingInvoice.notes || "",
          paymentMode: (editingInvoice as any).paymentMode as "Cash" | "Bank" | "UPI" | "Cheque" | undefined,
          bankAccountId: (editingInvoice as any).bankAccountId as string | undefined,
          chequeNumber: (editingInvoice as any).chequeNumber as string | undefined,
          upiReference: (editingInvoice as any).upiReference as string | undefined,
        },
        items: editingInvoice.items?.map((item: any) => ({
          itemId: item.itemId || "",
          weight: Number(item.weight) || 0,
          crates: Number(item.crates) || 0,
          boxes: Number(item.boxes) || 0,
          rate: Number(item.rate) || 0,
        })) || [
          {
            itemId: "",
            weight: 0,
            crates: 0,
            boxes: 0,
            rate: 0,
          },
        ],
        crateTransaction: {
          enabled: !!existingCrate,
          quantity: existingCrate?.quantity,
        },
      });
    } else if (!open || !editingInvoice) {
      // Reset to default values
      form.reset({
        invoice: {
          retailerId: "",
          invoiceDate: format(new Date(), "yyyy-MM-dd"),
          totalAmount: 0,
          paidAmount: 0,
          balanceAmount: 0,
          status: INVOICE_STATUS.UNPAID,
          notes: "",
          paymentMode: "Cash" as "Cash" | "Bank" | "UPI" | "Cheque" | undefined,
          bankAccountId: undefined,
          chequeNumber: undefined,
          upiReference: undefined,
        },
        items: [
          {
            itemId: "",
            weight: 0,
            crates: 0,
            boxes: 0,
            rate: 0,
          },
        ],
        crateTransaction: {
          enabled: false,
          quantity: undefined,
        },
      });
    }
  }, [open, editingInvoice, form]);

  // Metadata hooks for item/retailer lookups
  const itemMetadata = useItemMetadata(open);
  const retailerMetadata = useRetailerMetadata(open);
  const vendorMetadata = useVendorMetadata(open);

  // Data fetching queries
  const stockQuery = useQuery({
    queryKey: ["/api/stock"],
    queryFn: async () => {
      const response = await authenticatedApiRequest(
        "GET",
        "/api/stock?limit=100"
      );
      return response.json();
    },
    enabled: open,
  });

  // Fetch selected retailer data to check for on-account credit
  const selectedRetailerId = form.watch("invoice.retailerId");
  const selectedRetailerQuery = useQuery({
    queryKey: ["/api/retailers", selectedRetailerId],
    queryFn: async () => {
      if (!selectedRetailerId) return null;
      const response = await authenticatedApiRequest("GET", `/api/retailers/${selectedRetailerId}`);
      return response.json();
    },
    enabled: open && !!selectedRetailerId,
  });

  // Fetch bank accounts for payment mode selection
  const { data: bankAccounts } = useQuery({
    queryKey: ["/api/bank-accounts"],
    queryFn: async () => {
      const response = await authenticatedApiRequest('GET', '/api/bank-accounts');
      return response.json();
    },
    enabled: open,
  });

  // Watch payment mode and paid amount
  const watchedPaymentMode = form.watch("invoice.paymentMode");
  const watchedPaidAmount = form.watch("invoice.paidAmount");

  // Extract data arrays from query results
  const stockResult = stockQuery.data || [];

  // Calculation helper functions
  const getQuantityForCalculation = (item: any) => {
    try {
      const itemId = item.itemId;
      if (!itemId) return 0;
      
      const itemUnit = getItemUnit(itemId);
      
      // Calculate based on the item's unit
      if (itemUnit === "KGS") {
        return Number(item.weight) || 0;
      } else if (itemUnit === "BOX") {
        return Number(item.boxes) || 0;
      } else if (itemUnit === "CRATE") {
        return Number(item.crates) || 0;
      }
      
      return 0;
    } catch (error) {
      logCalculationError(error, "getQuantityForCalculation", { item });
      return 0;
    }
  };

  const calculateItemAmount = (rate: number, item: any) => {
    try {
      const numericRate = Number(rate) || 0;
      if (numericRate <= 0) return 0;

      const quantity = getQuantityForCalculation(item);
      return numericRate * quantity;
    } catch (error) {
      logCalculationError(error, "calculateItemAmount", { rate, item });
      return 0;
    }
  };

  const calculateTotalAmount = () => {
    try {
      const items = form.watch("items") || [];
      return items.reduce((total, item) => {
        const rate = Number(item.rate) || 0;
        const amount = calculateItemAmount(rate, item);
        return total + amount;
      }, 0);
    } catch (error) {
      logCalculationError(error, "calculateTotalAmount", {});
      return 0;
    }
  };

  const calculateOnAccountCredit = () => {
    const retailer = selectedRetailerQuery.data;
    if (!retailer) return { availableCredit: 0, applicableAmount: 0, projectedPaidAmount: 0, projectedBalance: 0 };
    
    const udhaaarBalance = parseFloat(retailer.udhaaarBalance || "0");
    const availableCredit = Math.max(0, -udhaaarBalance); // Negative balance = credit
    const totalAmount = calculateTotalAmount();
    const applicableAmount = Math.min(availableCredit, totalAmount);
    const projectedPaidAmount = applicableAmount;
    const projectedBalance = totalAmount - applicableAmount;
    
    return { availableCredit, applicableAmount, projectedPaidAmount, projectedBalance };
  };

  const getAvailableStock = (itemId: string) => {
    try {
      const stock = stockResult.find((s: any) => s.itemId === itemId);
      if (!stock) {
        return {
          crates: 0,
          boxes: 0,
          kgs: 0,
        };
      }
      return {
        crates: Number(stock.quantityInCrates) || 0,
        boxes: Number(stock.quantityInBoxes) || 0,
        kgs: Number(stock.quantityInKgs) || 0,
      };
    } catch (error) {
      return {
        crates: 0,
        boxes: 0,
        kgs: 0,
      };
    }
  };

  const getItemUnit = (itemId: string): "BOX" | "CRATE" | "KGS" | null => {
    return itemMetadata.getItemUnit(itemId);
  };

  const getItemName = (itemId: string) => {
    return itemMetadata.getItemName(itemId);
  };

  const getRetailerName = (retailerId: string) => {
    return retailerMetadata.getRetailerName(retailerId);
  };

  // Mutation for creating/updating invoice with optimistic UI
  // Updates all query variants (different pagination/filters) using updateAllVariants
  const mutation = useOptimisticMutation({
    mutationFn: async (data: InvoiceFormData) => {
      // Validate form data
      if (!data.invoice.retailerId) {
        throw new Error("Retailer is required");
      }
      if (!data.items || data.items.length === 0) {
        throw new Error("At least one item is required");
      }

      // Calculate total amount
      const totalAmount = calculateTotalAmount();
      
      // Check if on-account credit will be auto-applied
      const { applicableAmount: creditAmount } = calculateOnAccountCredit();
      
      // Force paidAmount=0 when credit exists (backend will auto-apply it)
      const paidAmount = creditAmount > 0 ? 0 : (Number(data.invoice.paidAmount) || 0);

      // Clamp balance amount to minimum 0 (guard against overpayment)
      const balanceAmount = Math.max(0, totalAmount - paidAmount);

      // Derive status from payment amounts
      let status: InvoiceStatus;
      if (paidAmount <= 0) {
        status = INVOICE_STATUS.UNPAID;
      } else if (paidAmount >= totalAmount) {
        status = INVOICE_STATUS.PAID;
      } else {
        status = INVOICE_STATUS.PARTIALLY_PAID;
      }

      // Construct invoice data
      const invoiceData: any = {
        invoice: {
          ...data.invoice,
          totalAmount: totalAmount.toString(),
          paidAmount: paidAmount.toString(),
          balanceAmount: balanceAmount.toString(),
          status: status,
        },
        items: data.items.map((item) => ({
          ...item,
          weight: item.weight.toString(),
          crates: item.crates.toString(),
          boxes: item.boxes.toString(),
          rate: item.rate.toString(),
          amount: calculateItemAmount(item.rate, item).toString(),
        })),
      };

      // Include payment mode fields when paid amount > 0 and no credit auto-application
      if (paidAmount > 0 && creditAmount === 0 && data.invoice.paymentMode) {
        invoiceData.invoice.paymentMode = data.invoice.paymentMode;
        if (data.invoice.bankAccountId) {
          invoiceData.invoice.bankAccountId = data.invoice.bankAccountId;
        }
        if (data.invoice.chequeNumber) {
          invoiceData.invoice.chequeNumber = data.invoice.chequeNumber;
        }
        if (data.invoice.upiReference) {
          invoiceData.invoice.upiReference = data.invoice.upiReference;
        }
      }

      // Add crate transaction if enabled
      if (data.crateTransaction?.enabled && data.crateTransaction.quantity) {
        (invoiceData as any).crateTransaction = {
          partyType: "retailer",
          retailerId: data.invoice.retailerId,
          transactionType: "Issued",
          quantity: data.crateTransaction.quantity.toString(), // Stringify to match API convention
          transactionDate: data.invoice.invoiceDate,
          notes: `Crates given with invoice`,
        };
      }

      // Determine endpoint and method
      const isEditing = !!editingInvoice;
      const endpoint = isEditing
        ? `/api/sales-invoices/${editingInvoice.id}`
        : "/api/sales-invoices";
      const method = isEditing ? "PUT" : "POST";

      const response = await authenticatedApiRequest(
        method,
        endpoint,
        invoiceData
      );
      if (!response.ok) {
        throw new Error(`Failed to ${isEditing ? "update" : "create"} invoice`);
      }
      return response.json();
    },
    // Update all query variants (different pagination/filter combinations)
    queryKey: ["/api/sales-invoices"],
    updateAllVariants: true,
    updateFn: (old: any, variables: InvoiceFormData) => {
      const isEditing = !!editingInvoice;
      const totalAmount = calculateTotalAmount();
      
      // Check if on-account credit will be auto-applied
      const { applicableAmount: creditAmount } = calculateOnAccountCredit();
      
      // Force paidAmount=0 when credit exists (backend will auto-apply it)
      const paidAmount = creditAmount > 0 ? 0 : (Number(variables.invoice.paidAmount) || 0);
      const balanceAmount = Math.max(0, totalAmount - paidAmount);

      let status: InvoiceStatus;
      if (paidAmount <= 0) {
        status = INVOICE_STATUS.UNPAID;
      } else if (paidAmount >= totalAmount) {
        status = INVOICE_STATUS.PAID;
      } else {
        status = INVOICE_STATUS.PARTIALLY_PAID;
      }

      const optimisticInvoice: any = {
        id: isEditing ? editingInvoice.id : `temp-${Date.now()}`,
        ...variables.invoice,
        totalAmount: totalAmount.toString(),
        paidAmount: paidAmount.toString(),
        balanceAmount: balanceAmount.toString(),
        status,
        createdAt: isEditing
          ? editingInvoice.createdAt
          : new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        items: variables.items.map((item: any) => ({
          ...item,
          weight: item.weight.toString(),
          crates: item.crates.toString(),
          boxes: item.boxes.toString(),
          rate: item.rate.toString(),
          amount: calculateItemAmount(item.rate, item).toString(),
        })),
      };

      // Always call optimistic helpers - they handle undefined old data
      if (isEditing) {
        return optimisticUpdate(old, optimisticInvoice);
      } else {
        return optimisticCreate(old, optimisticInvoice);
      }
    },
    onError: (error, variables) => {
      logFormError(error, "SalesInvoiceModal", { editingInvoice });
      toast.error(
        "Error",
        error instanceof Error ? error.message : "Failed to process invoice",
        {
          onRetry: () => {
            mutation.mutateAsync(variables);
          },
        }
      );
    },
    onSuccess: (data) => {
      const isEditing = !!editingInvoice;
      const crateTransactionEnabled = form.watch("crateTransaction.enabled");
      const { applicableAmount } = calculateOnAccountCredit();
      const creditMessage = applicableAmount > 0 ? ` (₹${applicableAmount.toFixed(2)} auto-applied from credit)` : "";

      // Trigger success animation
      setShowSuccessAnimation(true);
      setTimeout(() => setShowSuccessAnimation(false), 500);

      toast.success(
        "Success",
        `Invoice ${isEditing ? "updated" : "created"} successfully${creditMessage}${
          crateTransactionEnabled ? " with crate transaction" : ""
        }`
      );

      // Invalidate all related queries to get fresh server data
      queryClient.invalidateQueries({ queryKey: ["/api/sales-invoices"] });
      queryClient.invalidateQueries({ queryKey: ["/api/stock"] });
      queryClient.invalidateQueries({ queryKey: ["/api/crate-transactions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/retailers"] });

      // Close modal and reset form after animation
      setTimeout(() => {
        onOpenChange(false);
        form.reset();
      }, 300);
    },
  });

  // onSubmit handler
  const onSubmit = async (data: InvoiceFormData) => {
    try {
      await mutation.mutateAsync(data);
    } catch (error) {
      logFormError(error, "SalesInvoiceModal.onSubmit", { data });
    }
  };

  return (
    <MobileDrawerModal
      open={open}
      onOpenChange={onOpenChange}
      title={editingInvoice ? "Edit Sales Invoice" : "Create Sales Invoice"}
      fullScreenOnMobile={true}
    >
      <Form {...form}>
        <form
          onSubmit={form.handleSubmit(onSubmit)}
          className={`space-y-6 ${
            showSuccessAnimation ? "animate-success" : ""
          }`}
        >
          {/* Invoice details section */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base sm:text-lg">
                Invoice Details
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="invoice.retailerId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Retailer *</FormLabel>
                    <FormControl>
                      <AsyncRetailerSelect
                        value={field.value}
                        onChange={field.onChange}
                        isDisabled={!!editingInvoice}
                        error={!!form.formState.errors.invoice?.retailerId}
                        placeholder="Select retailer"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="invoice.invoiceDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Invoice Date *</FormLabel>
                    <FormControl>
                      <Input
                        type="date"
                        {...field}
                        data-testid="input-invoice-date"
                        autoComplete="off"
                        enterKeyHint="next"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </CardContent>
          </Card>

          {/* Invoice items section */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base sm:text-lg">
                Invoice Items
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {fields.map((field, index) => (
                <div
                  key={field.id}
                  className="border rounded-lg p-3 sm:p-4 space-y-4"
                >
                  <div className="flex justify-between items-center">
                    <h4 className="font-medium">Item {index + 1}</h4>
                    {fields.length > 1 && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => remove(index)}
                        data-testid={`button-remove-item-${index}`}
                      >
                        <Minus className="w-4 h-4" />
                      </Button>
                    )}
                  </div>

                  {/* Item Selection Row */}
                  <div className="space-y-3">
                    <FormField
                      control={form.control}
                      name={`items.${index}.itemId`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Item *</FormLabel>
                          <FormControl>
                            <AsyncItemSelect
                              value={field.value}
                              onChange={field.onChange}
                              error={!!form.formState.errors.items?.[index]?.itemId}
                              placeholder="Select item"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    {/* Unit Display */}
                    {form.watch(`items.${index}.itemId`) && (
                      <div className="flex items-center gap-2 text-sm">
                        <span className="font-medium">Unit:</span>
                        <span className="px-3 py-1.5 bg-muted rounded-md border">
                          {getItemUnit(form.watch(`items.${index}.itemId`)) || 'N/A'}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Quantity and Rate Fields Row */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">

                    <FormField
                      control={form.control}
                      name={`items.${index}.weight`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Weight (KG)</FormLabel>
                          <FormControl>
                            <Input
                              type="number"
                              step="0.01"
                              value={field.value}
                              onChange={(e) => {
                                const value = parseFloat(e.target.value) || 0;
                                const itemId = form.watch(
                                  `items.${index}.itemId`
                                );
                                const availableStock =
                                  getAvailableStock(itemId);

                                if (value > availableStock.kgs) {
                                  toast({
                                    title: "Insufficient Stock",
                                    description: `Only ${availableStock.kgs} kgs available. Cannot enter ${value} kgs.`,
                                    variant: "destructive",
                                  });
                                  field.onChange(availableStock.kgs);
                                } else {
                                  field.onChange(value);
                                }
                              }}
                              data-testid={`input-weight-${index}`}
                              inputMode="decimal"
                              enterKeyHint="next"
                              autoComplete="off"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name={`items.${index}.crates`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Crates</FormLabel>
                          <FormControl>
                            <Input
                              type="number"
                              value={field.value}
                              onChange={(e) => {
                                const value = parseInt(e.target.value) || 0;
                                const itemId = form.watch(
                                  `items.${index}.itemId`
                                );
                                const availableStock =
                                  getAvailableStock(itemId);

                                if (value > availableStock.crates) {
                                  toast({
                                    title: "Insufficient Stock",
                                    description: `Only ${availableStock.crates} crates available. Cannot enter ${value} crates.`,
                                    variant: "destructive",
                                  });
                                  field.onChange(
                                    Math.floor(availableStock.crates)
                                  );
                                } else {
                                  field.onChange(value);
                                }
                              }}
                              data-testid={`input-crates-${index}`}
                              inputMode="numeric"
                              enterKeyHint="next"
                              autoComplete="off"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name={`items.${index}.boxes`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Boxes</FormLabel>
                          <FormControl>
                            <Input
                              type="number"
                              value={field.value}
                              onChange={(e) => {
                                const value = parseInt(e.target.value) || 0;
                                const itemId = form.watch(
                                  `items.${index}.itemId`
                                );
                                const availableStock =
                                  getAvailableStock(itemId);

                                if (value > availableStock.boxes) {
                                  toast({
                                    title: "Insufficient Stock",
                                    description: `Only ${availableStock.boxes} boxes available. Cannot enter ${value} boxes.`,
                                    variant: "destructive",
                                  });
                                  field.onChange(
                                    Math.floor(availableStock.boxes)
                                  );
                                } else {
                                  field.onChange(value);
                                }
                              }}
                              data-testid={`input-boxes-${index}`}
                              inputMode="numeric"
                              enterKeyHint="next"
                              autoComplete="off"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name={`items.${index}.rate`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Rate (₹)</FormLabel>
                          <FormControl>
                            <Input
                              type="number"
                              step="0.01"
                              value={field.value}
                              onChange={(e) =>
                                field.onChange(parseFloat(e.target.value) || 0)
                              }
                              data-testid={`input-rate-${index}`}
                              inputMode="decimal"
                              enterKeyHint="done"
                              autoComplete="off"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <div className="flex flex-col justify-end">
                      <FormLabel>Amount</FormLabel>
                      <div className="h-11 flex items-center text-sm font-medium">
                        ₹
                        {calculateItemAmount(
                          form.watch(`items.${index}.rate`),
                          form.watch(`items.${index}`)
                        ).toFixed(2)}
                      </div>
                    </div>
                  </div>

                  {/* Available stock display */}
                  {form.watch(`items.${index}.itemId`) && (
                    <div className="flex items-center gap-2 text-sm">
                      <Package className="w-4 h-4 text-muted-foreground" />
                      <div>
                        <span className="font-medium">
                          Available stock for{" "}
                          {getItemName(form.watch(`items.${index}.itemId`))}:{" "}
                        </span>
                        <span className="text-muted-foreground">
                          {
                            getAvailableStock(
                              form.watch(`items.${index}.itemId`)
                            ).crates
                          }{" "}
                          crates,{" "}
                          {
                            getAvailableStock(
                              form.watch(`items.${index}.itemId`)
                            ).boxes
                          }{" "}
                          boxes,{" "}
                          {
                            getAvailableStock(
                              form.watch(`items.${index}.itemId`)
                            ).kgs
                          }{" "}
                          kgs
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              ))}

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  append({
                    itemId: "",
                    weight: 0,
                    crates: 0,
                    boxes: 0,
                    rate: 0,
                  })
                }
                data-testid="button-add-item"
                className="w-full sm:w-auto"
              >
                <Plus className="w-4 h-4 mr-2" />
                Add Item
              </Button>
            </CardContent>
          </Card>

          {/* Total amount display */}
          <div className="bg-muted p-3 sm:p-4 rounded-lg">
            <div className="text-base sm:text-lg font-semibold">
              Total Amount: ₹{calculateTotalAmount().toFixed(2)}
            </div>
          </div>

          {/* Payment Details Section */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base sm:text-lg">
                Payment Details {editingInvoice ? "(View Only)" : "(Optional)"}
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(() => {
                const { applicableAmount: creditAmount } = calculateOnAccountCredit();
                const hasCredit = creditAmount > 0;

                  return (
                    <>
                      <FormField
                        control={form.control}
                        name="invoice.paidAmount"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Paid Amount</FormLabel>
                            <FormControl>
                              <Input
                                type="number"
                                step="0.01"
                                value={field.value}
                                onChange={(e) =>
                                  field.onChange(parseFloat(e.target.value) || 0)
                                }
                                data-testid="input-paid-amount"
                                inputMode="decimal"
                                enterKeyHint="done"
                                autoComplete="off"
                                disabled={hasCredit || !!editingInvoice}
                                placeholder="Enter amount paid (optional)"
                              />
                            </FormControl>
                            {hasCredit ? (
                              <p className="text-sm text-muted-foreground">
                                On-account credit will be auto-applied. Record additional payments separately after invoice creation.
                              </p>
                            ) : (
                              watchedPaidAmount > 0 && (
                                <p className="text-sm text-muted-foreground">
                                  Please select a payment method below.
                                </p>
                              )
                            )}
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      {/* Payment Mode Selection - shown when paidAmount > 0 and no credit, or in edit mode with existing payment */}
                      {((watchedPaidAmount > 0 && !hasCredit) || (editingInvoice && watchedPaidAmount > 0)) && (
                        <>
                          <FormField
                            control={form.control}
                            name="invoice.paymentMode"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Payment Method *</FormLabel>
                                <Select onValueChange={field.onChange} value={field.value} disabled={!!editingInvoice}>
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
                              name="invoice.bankAccountId"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>Bank Account *</FormLabel>
                                  <Select onValueChange={field.onChange} value={field.value} disabled={!!editingInvoice}>
                                    <FormControl>
                                      <SelectTrigger data-testid="select-bank-account">
                                        <SelectValue placeholder="Select bank account" />
                                      </SelectTrigger>
                                    </FormControl>
                                    <SelectContent>
                                      {bankAccounts?.map((account: any) => (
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
                              name="invoice.upiReference"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>UPI Reference *</FormLabel>
                                  <FormControl>
                                    <Input
                                      placeholder="Enter UPI reference/transaction ID"
                                      {...field}
                                      data-testid="input-upi-reference"
                                      disabled={!!editingInvoice}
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
                              name="invoice.chequeNumber"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>Cheque Number *</FormLabel>
                                  <FormControl>
                                    <Input
                                      placeholder="Enter cheque number"
                                      {...field}
                                      data-testid="input-cheque-number"
                                      disabled={!!editingInvoice}
                                    />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                          )}
                        </>
                      )}
                    </>
                  );
              })()}
            </CardContent>
          </Card>

          {/* On-Account Credit Section */}
          {selectedRetailerId && selectedRetailerQuery.data && (() => {
            const { availableCredit, applicableAmount, projectedPaidAmount, projectedBalance } = calculateOnAccountCredit();
            
            if (availableCredit > 0) {
              return (
                <Card className="border-green-200 bg-green-50">
                  <CardHeader>
                    <CardTitle className="text-base sm:text-lg flex items-center gap-2">
                      <IndianRupee className="h-5 w-5 text-green-600" />
                      On-Account Credit Available
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-muted-foreground">Available Credit:</span>
                      <span className="text-sm font-semibold text-green-600">₹{availableCredit.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-muted-foreground">Will be Applied:</span>
                      <span className="text-sm font-semibold text-green-600">₹{applicableAmount.toFixed(2)}</span>
                    </div>
                    <Separator />
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-muted-foreground">Invoice Total:</span>
                      <span className="text-sm font-medium">₹{calculateTotalAmount().toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-muted-foreground">Auto-Paid Amount:</span>
                      <span className="text-sm font-semibold text-blue-600">₹{projectedPaidAmount.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-muted-foreground">Remaining Balance:</span>
                      <span className="text-sm font-semibold text-orange-600">₹{projectedBalance.toFixed(2)}</span>
                    </div>
                    <Alert className="mt-3">
                      <AlertDescription className="text-xs">
                        {applicableAmount >= calculateTotalAmount() 
                          ? "This invoice will be fully paid using on-account credit."
                          : `₹${applicableAmount.toFixed(2)} will be automatically applied from your on-account credit. The remaining ₹${projectedBalance.toFixed(2)} will be added to the retailer's udhaar balance.`
                        }
                      </AlertDescription>
                    </Alert>
                  </CardContent>
                </Card>
              );
            }
            return null;
          })()}

          {/* Crate Transaction Section */}
          <Card>
            <CardHeader>
              <div className="flex items-center space-x-2">
                <Package className="h-5 w-5 text-muted-foreground" />
                <CardTitle className="text-base sm:text-lg">
                  Crate Transaction (Optional)
                </CardTitle>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <FormField
                control={form.control}
                name="crateTransaction.enabled"
                render={({ field }) => (
                  <FormItem className="flex flex-row items-start space-x-3 space-y-0">
                    <FormControl>
                      <div className="flex items-center justify-center min-w-[44px] min-h-[44px]">
                        <Checkbox
                          checked={field.value}
                          onCheckedChange={field.onChange}
                          data-testid="checkbox-crate-transaction"
                        />
                      </div>
                    </FormControl>
                    <div className="space-y-1 leading-none">
                      <FormLabel>
                        Record crate transaction with this invoice
                      </FormLabel>
                      <p className="text-sm text-muted-foreground">
                        Automatically track crates given to the retailer
                      </p>
                      {editingInvoice && editingInvoice.crateTransactions && editingInvoice.crateTransactions.length > 0 && (
                        <p className="text-sm text-blue-600 dark:text-blue-400">
                          Existing crate transaction: {editingInvoice.crateTransactions[0].quantity} crates. You can modify or remove it.
                        </p>
                      )}
                    </div>
                  </FormItem>
                )}
              />

              {form.watch("crateTransaction.enabled") && (
                <FormField
                  control={form.control}
                  name="crateTransaction.quantity"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Number of Crates *</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          min="1"
                          inputMode="numeric"
                          enterKeyHint="done"
                          autoComplete="off"
                          placeholder="Enter number of crates"
                          {...field}
                          value={field.value || ""}
                          onChange={(e) =>
                            field.onChange(
                              parseInt(e.target.value) || undefined
                            )
                          }
                          data-testid="input-crate-quantity"
                        />
                      </FormControl>
                      <p className="text-sm text-muted-foreground">
                        Crates will be marked as "Given" to{" "}
                        {form.watch("invoice.retailerId")
                          ? getRetailerName(form.watch("invoice.retailerId"))
                          : "the selected retailer"}
                      </p>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
            </CardContent>
          </Card>

          {/* Notes section */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base sm:text-lg">
                Additional Information
              </CardTitle>
            </CardHeader>
            <CardContent>
              <FormField
                control={form.control}
                name="invoice.notes"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Notes</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder="Enter notes (optional)"
                        {...field}
                        data-testid="textarea-notes"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </CardContent>
          </Card>

          {/* Form actions */}
          <div className="flex flex-col sm:flex-row justify-end gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              data-testid="button-cancel"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={mutation.isPending}
              data-testid="button-submit"
            >
              {editingInvoice ? "Update Invoice" : "Create Invoice"}
            </Button>
          </div>
        </form>
      </Form>
    </MobileDrawerModal>
  );
}
