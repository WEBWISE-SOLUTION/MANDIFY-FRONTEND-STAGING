import { useState } from "react";
import { useParams, useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import AppLayout from "@/components/layout/app-layout";
import InvoiceDetailsView from "@/components/invoice/invoice-details-view";
import PaymentForm from "@/components/forms/payment-form";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ArrowLeft, Loader2, Share, Copy, Check, MessageSquare, Download, Trash2 } from "lucide-react";
import { authenticatedApiRequest } from "@/lib/auth";
import { useToast } from "@/hooks/use-toast";
import { useTenantSlug } from "@/contexts/tenant-slug-context";
import { PERMISSIONS } from "@/lib/permissions";
import { PermissionGuard } from "@/components/ui/permission-guard";
import ConfirmationDialog from "@/components/ui/confirmation-dialog";
import { INVOICE_STATUS } from "../../shared/schema";

export default function PurchaseInvoiceDetailPage() {
  const { invoiceId } = useParams<{ invoiceId: string }>();
  const [, setLocation] = useLocation();
  const { slug } = useTenantSlug();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [showPaymentForm, setShowPaymentForm] = useState(false);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [sendingWhatsApp, setSendingWhatsApp] = useState(false);
  const [downloadingPDF, setDownloadingPDF] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  // Fetch invoice data
  const { data: invoice, isLoading: invoiceLoading, error: invoiceError, refetch: refetchInvoice } = useQuery({
    queryKey: ['/api/purchase-invoices', invoiceId],
    queryFn: async () => {
      const response = await authenticatedApiRequest('GET', `/api/purchase-invoices/${invoiceId}`);
      return response.json();
    },
    enabled: !!invoiceId,
  });

  // Fetch all payments and filter by invoiceId
  const { data: allPayments, isLoading: paymentsLoading } = useQuery({
    queryKey: ['/api/payments'],
    queryFn: async () => {
      const response = await authenticatedApiRequest('GET', '/api/payments');
      return response.json();
    },
  });

  // Filter payments for this specific invoice
  const payments = allPayments?.filter((payment: any) => payment.invoiceId === invoiceId) || [];

  // Create share link mutation
  const createShareLinkMutation = useMutation({
    mutationFn: async () => {
      const response = await authenticatedApiRequest('POST', `/api/purchase-invoices/${invoiceId}/share-link`);
      return response.json();
    },
    onSuccess: (data) => {
      const frontendUrl = `${window.location.origin}/public/purchase-invoices/${data.data.shareLink.token}`;
      setShareUrl(frontendUrl);
      setShareDialogOpen(true);
      toast({
        title: 'Share link created',
        description: 'Public share link has been generated successfully',
      });
    },
    onError: (error) => {
      toast({
        title: 'Error',
        description: error instanceof Error ? error.message : 'Failed to create share link',
        variant: 'destructive',
      });
    },
  });

  // Send WhatsApp mutation
  const sendWhatsAppMutation = useMutation({
    mutationFn: async () => {
      const response = await authenticatedApiRequest('POST', '/api/whatsapp/send/purchase-invoice', {
        invoiceId: invoiceId,
      });
      return response.json();
    },
    onSuccess: (data) => {
      toast({
        title: 'WhatsApp sent',
        description: 'Invoice has been sent via WhatsApp successfully',
      });
      setSendingWhatsApp(false);
      // Invalidate WhatsApp messages query to refresh logs
      queryClient.invalidateQueries({ queryKey: ['/api/whatsapp/messages'] });
      
      // Show credit warning if applicable
      if (data.creditWarning) {
        toast({
          title: 'Low Credit Warning',
          description: `${data.creditWarning}. Remaining credits: ${data.remainingCredits}`,
          variant: 'default',
        });
      }
    },
    onError: (error: any) => {
      setSendingWhatsApp(false);
      
      // Handle insufficient credits error
      if (error.message?.includes('Insufficient') || error.message?.includes('credits')) {
        toast({
          title: 'Insufficient Credits',
          description: 'You do not have enough WhatsApp credits. Please contact your administrator.',
          variant: 'destructive',
        });
      } else {
        toast({
          title: 'Error',
          description: error instanceof Error ? error.message : 'Failed to send WhatsApp message',
          variant: 'destructive',
        });
      }
    },
  });

  // Delete invoice mutation
  const deleteInvoiceMutation = useMutation({
    mutationFn: async () => {
      await authenticatedApiRequest('DELETE', `/api/purchase-invoices/${invoiceId}`);
    },
    onSuccess: () => {
      setDeleteDialogOpen(false);
      toast({
        title: 'Invoice deleted',
        description: 'Purchase invoice has been deleted successfully',
      });
      queryClient.invalidateQueries({ queryKey: ['/api/purchase-invoices', invoiceId] });
      queryClient.invalidateQueries({ queryKey: ['/api/purchase-invoices'] });
      setLocation(`/${slug}/purchase-invoices`);
    },
    onError: (error: any) => {
      toast({
        title: 'Error',
        description: error instanceof Error ? error.message : 'Failed to delete invoice',
        variant: 'destructive',
      });
    },
  });

  const handleBack = () => {
    setLocation(`/${slug}/purchase-invoices`);
  };

  const handleRetry = () => {
    refetchInvoice();
  };

  const handleShare = () => {
    createShareLinkMutation.mutate();
  };

  const handleCopyLink = async () => {
    if (shareUrl) {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      toast({
        title: 'Copied!',
        description: 'Share link copied to clipboard',
      });
    }
  };

  const handleSendWhatsApp = () => {
    if (!invoice?.vendor?.phone) {
      toast({
        title: 'No phone number',
        description: 'Vendor does not have a phone number configured',
        variant: 'destructive',
      });
      return;
    }
    
    setSendingWhatsApp(true);
    sendWhatsAppMutation.mutate();
  };

  const handleDownloadPDF = async () => {
    setDownloadingPDF(true);
    try {
      const response = await authenticatedApiRequest('GET', `/api/purchase-invoices/${invoiceId}/pdf`);
      if (!response.ok) {
        const text = await response.text();
        throw new Error(text || 'Failed to download PDF');
      }
      const blob = await response.blob();
      
      // Create a temporary URL for the blob
      const url = window.URL.createObjectURL(blob);
      
      // Sanitize filename and provide fallback
      const sanitize = (s: string) => s.replace(/[^a-zA-Z0-9._-]/g, '-');
      const invoiceNum = invoice?.invoiceNumber ? sanitize(invoice.invoiceNumber) : invoiceId;
      const cd = response.headers.get('Content-Disposition');
      const serverName = cd && /filename="?([^";]+)"?/.exec(cd)?.[1];
      
      // Create a temporary anchor element and trigger download
      const link = document.createElement('a');
      link.href = url;
      link.download = serverName || `purchase-invoice-${invoiceNum}.pdf`;
      document.body.appendChild(link);
      link.click();
      
      // Cleanup
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
      
      toast({
        title: 'PDF Downloaded',
        description: 'Invoice PDF has been downloaded successfully',
      });
    } catch (error) {
      toast({
        title: 'Download Failed',
        description: error instanceof Error ? error.message : 'Failed to download PDF',
        variant: 'destructive',
      });
    } finally {
      setDownloadingPDF(false);
    }
  };

  const handleDeleteInvoice = () => {
    setDeleteDialogOpen(true);
  };

  const confirmDeleteInvoice = async () => {
    await deleteInvoiceMutation.mutateAsync();
  };

  // Loading state
  if (invoiceLoading) {
    return (
      <AppLayout>
        <div className="flex-1 flex flex-col bg-muted/30">
          <header className="bg-card shadow-sm border-b">
            <div className="flex items-center justify-between px-4 py-2">
              <div className="flex items-center space-x-4">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleBack}
                  className="flex items-center space-x-2"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Back to Purchase Invoices</span>
                </Button>
              </div>
            </div>
          </header>
          <main className="flex-1 p-6">
            <div className="max-w-6xl mx-auto">
              <Card className="p-8">
                <div className="flex items-center justify-center space-x-2">
                  <Loader2 className="h-6 w-6 animate-spin" />
                  <span>Loading invoice details...</span>
                </div>
              </Card>
            </div>
          </main>
        </div>
      </AppLayout>
    );
  }

  // Error state// Error state
  if (invoiceError) {
    return (
      <AppLayout>
        <div className="flex-1 flex flex-col bg-muted/30">
          <header className="bg-card shadow-sm border-b">
            <div className="flex items-center justify-between px-4 py-2">
              <div className="flex items-center space-x-4">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleBack}
                  className="flex items-center space-x-2"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Back to Purchase Invoices</span>
                </Button>
              </div>
            </div>
          </header>
          <main className="flex-1 p-6">
            <div className="max-w-6xl mx-auto">
              <Card className="p-8">
                <div className="text-center space-y-4">
                  <h2 className="text-xl font-semibold text-destructive">Error Loading Invoice</h2>
                  <p className="text-muted-foreground">
                    There was an error loading the invoice details. Please try again.
                  </p>
                  <div className="flex items-center justify-center space-x-4">
                    <Button onClick={handleRetry} variant="default">
                      Try Again
                    </Button>
                    <Button onClick={handleBack} variant="outline">
                      Back to List
                    </Button>
                  </div>
                </div>
              </Card>
            </div>
          </main>
        </div>
      </AppLayout>
    );
  }

  // Not found// Not found state
  if (!invoice && !invoiceLoading) {
    return (
      <AppLayout>
        <div className="flex-1 flex flex-col bg-muted/30">
          <header className="bg-card shadow-sm border-b">
            <div className="flex items-center justify-between px-4 py-2">
              <div className="flex items-center space-x-4">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleBack}
                  className="flex items-center space-x-2"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Back to Purchase Invoices</span>
                </Button>
              </div>
            </div>
          </header>
          <main className="flex-1 p-6">
            <div className="max-w-6xl mx-auto">
              <Card className="p-8">
                <div className="text-center space-y-4">
                  <h2 className="text-xl font-semibold">Invoice Not Found</h2>
                  <p className="text-muted-foreground">
                    The requested purchase invoice could not be found.
                  </p>
                  <Button onClick={handleBack} variant="default">
                    Back to Purchase Invoices
                  </Button>
                </div>
              </Card>
            </div>
          </main>
        </div>
      </AppLayout>
    );
  }

  return (
    <>
      <AppLayout>
        <div className="flex-1 flex flex-col bg-muted/30">
          <header className="bg-card shadow-sm border-b">
            <div className="flex items-center justify-between px-4 py-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-4">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleBack}
                    className="flex items-center space-x-2"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    <span>Back to Purchase Invoices</span>
                  </Button>
                  <h1 className="text-xl font-semibold">
                    Purchase Invoice - {invoice?.invoiceNumber}
                  </h1>
                </div>
                <div className="flex items-center space-x-2">
                  <PermissionGuard permission={PERMISSIONS.SEND_WHATSAPP_MESSAGES}>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleSendWhatsApp}
                      disabled={sendingWhatsApp || !invoice?.vendor?.phone}
                      className="flex items-center space-x-2"
                      title={!invoice?.vendor?.phone ? 'Vendor has no phone number' : 'Send via WhatsApp'}
                      data-testid="button-send-whatsapp"
                    >
                      {sendingWhatsApp ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <MessageSquare className="h-4 w-4" />
                      )}
                      <span>WhatsApp</span>
                    </Button>
                  </PermissionGuard>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleShare}
                    disabled={createShareLinkMutation.isPending}
                    className="flex items-center space-x-2"
                    data-testid="button-share"
                  >
                    {createShareLinkMutation.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Share className="h-4 w-4" />
                    )}
                    <span>Share</span>
                  </Button>
                  <PermissionGuard permission={PERMISSIONS.VIEW_PURCHASE_INVOICES}>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleDownloadPDF}
                      disabled={downloadingPDF}
                      className="flex items-center space-x-2"
                      data-testid="button-download-pdf"
                    >
                      {downloadingPDF ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                    <span>Download PDF</span>
                  </Button>
                </PermissionGuard>
                {invoice?.status === INVOICE_STATUS.UNPAID && (
                  <PermissionGuard permission={PERMISSIONS.DELETE_PURCHASE_INVOICES}>
                    <Button
                        variant="destructive"
                        size="sm"
                        onClick={handleDeleteInvoice}
                        disabled={deleteInvoiceMutation.isPending}
                        className="flex items-center space-x-2"
                        data-testid="button-delete-invoice"
                      >
                        {deleteInvoiceMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                        <span>Delete</span>
                      </Button>
                    </PermissionGuard>
                  )}
                </div>
              </div>
            </div>
          </header>
          <main className="flex-1 p-6">
            <div className="max-w-6xl mx-auto">
              <InvoiceDetailsView
                invoice={invoice}
                payments={payments}
                onAddPayment={() => setShowPaymentForm(true)}
                isPurchaseInvoice={true}
              />
            </div>
          </main>
        </div>
      </AppLayout>

      <PaymentForm
        open={showPaymentForm}
        onOpenChange={setShowPaymentForm}
        preSelectedInvoiceId={invoiceId}
      />

      <Dialog open={shareDialogOpen} onOpenChange={setShareDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Share Invoice</DialogTitle>
            <DialogDescription>
              Anyone with this link can view the invoice details without logging in.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="flex items-center space-x-2">
              <Input
                value={shareUrl || ''}
                readOnly
                className="flex-1"
              />
              <Button
                size="icon"
                variant="outline"
                onClick={handleCopyLink}
              >
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">
              This link will remain active and can be shared with vendors or other parties.
            </p>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmationDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        title="Delete Purchase Invoice?"
        description="Are you sure you want to delete this purchase invoice? This action cannot be undone. The invoice, all associated payments, stock movements, and crate transactions will be permanently deleted."
        confirmLabel="Delete Invoice"
        cancelLabel="Cancel"
        variant="destructive"
        isLoading={deleteInvoiceMutation.isPending}
        onConfirm={confirmDeleteInvoice}
      />
    </>
  );
}