import React, { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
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
  FormDescription,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { authenticatedApiRequest } from "@/lib/auth";
import { BankAccount } from "../../../shared/schema";
import { Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { ErrorBoundary } from "@/components/error-boundary";

// Helper function to format date to YYYY-MM-DD in local timezone
const formatDateForInput = (date: Date | null | undefined): string => {
  if (!date) return "";
  const d = new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

// Client-side validation schema matching the backend
const bankAccountFormSchema = z.object({
  name: z.string().min(1, "Bank account name is required"),
  accountNumber: z.string().min(1, "Account number is required"),
  bankName: z.string().min(1, "Bank name is required"),
  accountType: z.enum(['Savings', 'Current', 'CC', 'OD']),
  usageLimit: z.string().optional().refine((val) => {
    if (!val || val === "") return true;
    const num = parseFloat(val);
    return !isNaN(num) && num > 0;
  }, "Usage limit must be a positive number"),
  ifscCode: z.string().optional(),
  balance: z.string().optional().refine((val) => {
    if (!val || val === "") return true;
    const num = parseFloat(val);
    return !isNaN(num);
  }, "Balance must be a valid number"),
  openingDate: z.string().optional(),
  isActive: z.boolean(),
})
.refine((data) => {
  if (data.accountType === 'CC' || data.accountType === 'OD') {
    return data.usageLimit && parseFloat(data.usageLimit) > 0;
  }
  return true;
}, {
  message: "CC and OD accounts require a usage limit greater than 0",
  path: ["usageLimit"]
})
.refine((data) => {
  if (data.accountType === 'Savings' || data.accountType === 'Current') {
    return !data.usageLimit || data.usageLimit === "";
  }
  return true;
}, {
  message: "Savings and Current accounts should not have a usage limit",
  path: ["usageLimit"]
})
.refine((data) => {
  if (!data.balance || data.balance === "") return true;
  const balanceNum = parseFloat(data.balance);
  
  // Check if it's a valid number
  if (isNaN(balanceNum)) return false;
  
  // For CC/OD accounts, allow any numeric value (positive or negative)
  if (data.accountType === "CC" || data.accountType === "OD") {
    return true;
  }
  
  // For Savings/Current accounts, enforce non-negative balances
  return balanceNum >= 0;
}, {
  message: "Balance must be a valid number. For Savings and Current accounts, balance cannot be negative.",
  path: ["balance"]
});

type BankAccountFormData = z.infer<typeof bankAccountFormSchema>;

interface BankAccountFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bankAccount?: BankAccount | null;
}

function BankAccountFormContent({ open, onOpenChange, bankAccount }: BankAccountFormProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const isEditing = !!bankAccount;

  const form = useForm<BankAccountFormData>({
    resolver: zodResolver(bankAccountFormSchema),
    defaultValues: {
      name: "",
      accountNumber: "",
      bankName: "",
      accountType: "Savings",
      usageLimit: "",
      ifscCode: "",
      balance: "0.00",
      openingDate: "",
      isActive: true,
    },
  });

  const watchedAccountType = form.watch("accountType");

  useEffect(() => {
    if (open) {
      if (isEditing && bankAccount) {
        form.reset({
          name: bankAccount.name,
          accountNumber: bankAccount.accountNumber,
          bankName: bankAccount.bankName,
          accountType: (bankAccount.accountType as "Savings" | "Current" | "CC" | "OD") || "Savings",
          usageLimit: bankAccount.usageLimit || "",
          ifscCode: bankAccount.ifscCode || "",
          balance: bankAccount.balance || "0.00",
          isActive: bankAccount.isActive ?? true,
        });
      } else {
        form.reset({
          name: "",
          accountNumber: "",
          bankName: "",
          accountType: "Savings",
          usageLimit: "",
          ifscCode: "",
          balance: "0.00",
          openingDate: "",
          isActive: true,
        });
      }
    }
  }, [open, bankAccount, isEditing, form]);

  useEffect(() => {
    if (watchedAccountType === 'Savings' || watchedAccountType === 'Current') {
      form.setValue('usageLimit', '');
    }
  }, [watchedAccountType, form]);

  const mutation = useMutation({
    mutationFn: async (data: BankAccountFormData) => {
      const url = isEditing 
        ? `/api/bank-accounts/${bankAccount!.id}`
        : `/api/bank-accounts`;
      
      const method = isEditing ? "PUT" : "POST";
      
      // Build payload: Don't send balance/openingDate in edit mode, remove empty openingDate in create mode
      let payload = data;
      if (isEditing) {
        payload = { ...data, balance: undefined, openingDate: undefined };
      } else {
        // For creation, remove empty openingDate
        if (data.openingDate === "") {
          const { openingDate, ...dataWithoutDate } = data;
          payload = dataWithoutDate as BankAccountFormData;
        }
      }
      
      const response = await authenticatedApiRequest(method, url, payload);
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: `Bank account ${isEditing ? 'updated' : 'created'}`,
        description: `Bank account has been ${isEditing ? 'updated' : 'created'} successfully`,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/bank-accounts"] });
      onOpenChange(false);
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || `Failed to ${isEditing ? 'update' : 'create'} bank account`,
        variant: "destructive",
      });
    },
  });

  const onSubmit = (data: BankAccountFormData) => {
    mutation.mutate(data);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[calc(100vw-2rem)] sm:max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEditing ? "Edit Bank Account" : "Add Bank Account"}
          </DialogTitle>
        </DialogHeader>
        
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem className="md:col-span-2">
                    <FormLabel>Bank Account Name</FormLabel>
                    <FormControl>
                      <Input placeholder="Enter account name" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              
              <FormField
                control={form.control}
                name="accountNumber"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Account Number</FormLabel>
                    <FormControl>
                      <Input placeholder="Enter account number" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              
              <FormField
                control={form.control}
                name="bankName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Bank Name</FormLabel>
                    <FormControl>
                      <Input placeholder="Enter bank name" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="accountType"
                render={({ field }) => (
                  <FormItem className="md:col-span-2">
                    <FormLabel>Account Type</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value} disabled={isEditing}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select account type" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="Savings">Savings Account</SelectItem>
                        <SelectItem value="Current">Current Account</SelectItem>
                        <SelectItem value="CC">CC (Cash Credit) Account</SelectItem>
                        <SelectItem value="OD">OD (Overdraft) Account</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormDescription>
                      {(field.value === 'CC' || field.value === 'OD') 
                        ? 'CC and OD accounts allow negative initial balances to represent used credit limits. Savings and Current accounts must have non-negative balances.'
                        : 'CC and OD accounts allow negative initial balances to represent used credit limits. Savings and Current accounts must have non-negative balances.'}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {(watchedAccountType === 'CC' || watchedAccountType === 'OD') && (
                <FormField
                  control={form.control}
                  name="usageLimit"
                  render={({ field }) => (
                    <FormItem className="md:col-span-2">
                      <FormLabel className="flex items-center gap-2">
                        Usage Limit *
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger>
                              <Info className="h-4 w-4 text-muted-foreground" />
                            </TooltipTrigger>
                            <TooltipContent>
                              <p>Maximum overdraft/credit limit for this account</p>
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </FormLabel>
                      <FormControl>
                        <Input 
                          type="number" 
                          step="0.01" 
                          min="0.01" 
                          placeholder="0.00" 
                          {...field} 
                        />
                      </FormControl>
                      <FormDescription>
                        The maximum amount this account can go into negative balance
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
              
              <FormField
                control={form.control}
                name="ifscCode"
                render={({ field }) => (
                  <FormItem className="md:col-span-2">
                    <FormLabel>IFSC Code (Optional)</FormLabel>
                    <FormControl>
                      <Input placeholder="Enter IFSC code" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              
              {!isEditing && (
                <FormField
                  control={form.control}
                  name="balance"
                  render={({ field }) => (
                    <FormItem className="md:col-span-2">
                      <FormLabel className="flex items-center gap-2">
                        Initial Balance
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger>
                              <Info className="h-4 w-4 text-muted-foreground" />
                            </TooltipTrigger>
                            <TooltipContent>
                              <p>Balance can only be set during creation</p>
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </FormLabel>
                      <FormControl>
                        <Input 
                          type="number" 
                          step="0.01" 
                          placeholder="0.00" 
                          {...field} 
                        />
                      </FormControl>
                      <FormDescription>
                        Enter the current balance. For CC/OD accounts, negative values represent used credit limit.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
              
              {!isEditing && (
                <FormField
                  control={form.control}
                  name="openingDate"
                  render={({ field }) => (
                    <FormItem className="md:col-span-2">
                      <FormLabel>Opening Date (Optional)</FormLabel>
                      <FormControl>
                        <Input 
                          type="date"
                          {...field} 
                          data-testid="input-opening-date"
                        />
                      </FormControl>
                      <FormDescription>
                        Date for the opening balance (defaults to today if not specified)
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
              
              <FormField
                control={form.control}
                name="isActive"
                render={({ field }) => (
                  <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3 shadow-sm md:col-span-2">
                    <div className="space-y-0.5">
                      <FormLabel>Active Status</FormLabel>
                      <FormDescription>
                        Enable or disable this bank account
                      </FormDescription>
                    </div>
                    <FormControl>
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />
            </div>
            
            <div className="flex flex-col sm:flex-row justify-end gap-2 pt-4">
              <Button 
                type="button" 
                variant="outline" 
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={mutation.isPending}>
                {mutation.isPending ? "Saving..." : (isEditing ? "Update" : "Create")}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

export default function BankAccountForm(props: BankAccountFormProps) {
  return (
    <ErrorBoundary>
      <BankAccountFormContent {...props} />
    </ErrorBoundary>
  );
}