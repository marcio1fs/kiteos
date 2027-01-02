'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { useAuthStore, apiFetch } from '@/lib/store'
import { maskCPFCNPJ, formatCPFCNPJ } from '@/lib/validators'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  ShoppingCart,
  Search,
  Plus,
  Minus,
  Trash2,
  Loader2,
  CreditCard,
  Banknote,
  QrCode,
  X,
  Check,
  Receipt,
  User,
  Package,
  Tag,
  ArrowLeft,
  ChevronRight,
  Printer,
  FileText,
  Wallet,
  Keyboard,
  Percent,
  Eraser,
  UserPlus,
  CircleDollarSign,
  CheckCircle2,
  Clock,
  Pause,
  Play,
  Camera,
  ClipboardList,
  Barcode,
  Copy,
} from 'lucide-react'

// =============================================
// TYPES
// =============================================
interface PartData {
  id: string
  sku: string
  description: string
  quantity: number
  salePrice: number
  costPrice: number
  unit: string
  minQuantity: number
  ncm?: string | null
  cfop?: string | null
  location?: string | null
  deleted?: boolean
}

interface ClientSimple {
  id: string
  name: string
  cpfCnpj?: string | null
  phone?: string | null
  creditLimit?: number | string | null
}

interface EmployeeSimple {
  id: string
  name: string
}

interface CartItem {
  partId: string
  description: string
  sku: string
  quantity: number
  unitPrice: number
  totalPrice: number
  available: number
  unit: string
}

interface HeldSale {
  id: string
  at: string
  label: string
  items: CartItem[]
  discount: number
  discountType: 'VALUE' | 'PERCENT'
  obs: string
  clientId: string | null
  clientName: string
  sellerId: string
}

interface ClientCredit {
  creditLimit: number | null
  emAberto: number
  vendasAbertas: number
  disponivel: number | null
}

interface OsResumo {
  id: string
  number: string
  status: string
  clientName: string
  vehicle: string
  total: number
}

interface PixData {
  saleId: string
  number: string
  amount: number
  qrCode: string
  qrCodeBase64: string | null
  sale: SaleData
}

interface SaleData {
  id: string
  number: string
  status: string
  discount: number
  totalAmount: number
  valorSplit?: number | null
  valorLiquido?: number | null
  paymentMethod?: string | null
  paidAt?: string | null
  obs?: string | null
  clientId?: string | null
  client?: ClientSimple | null
  createdAt: string
  items: {
    id: string
    description: string
    quantity: number
    unitPrice: number
    totalPrice: number
    partId?: string | null
  }[]
}

// =============================================
// HELPERS
// =============================================
function formatCurrency(value: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value)
}

function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const STATUS_CONFIG: Record<string, { label: string; color: string }> = {
  ABERTA: { label: 'Aberta', color: 'bg-yellow-100 text-yellow-800 border-yellow-200' },
  PAGA: { label: 'Paga', color: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  CANCELADA: { label: 'Cancelada', color: 'bg-red-100 text-red-800 border-red-200' },
}

import { printReport, buildReportHeader, fmtCurrency, fmtDate } from '@/lib/print-utils'
import { toast } from 'sonner'
import { calcularDescontoPDV, calcularTroco, rotuloPagamento, calcularParcelas, montarRotuloEspera } from '@/lib/pdv/pdv-helpers'
import { PdvReceipt } from '@/components/modules/pdv-receipt'
import { ClientInvoiceDoc, type ClientInvoiceData } from '@/components/modules/client-invoice-doc'

// =============================================
// MAIN PDV COMPONENT
// =============================================
export function PDVModule() {
  const { user, office: authOffice } = useAuthStore()
  const officeId = user?.officeId || ''

  // Cart state
  const [cart, setCart] = useState<CartItem[]>([])
  const [discount, setDiscount] = useState(0)
  const [discountType, setDiscountType] = useState<'VALUE' | 'PERCENT'>('VALUE')
  const [obs, setObs] = useState('')
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null)
  const [selectedClientName, setSelectedClientName] = useState('')

  // Product search
  const [searchTerm, setSearchTerm] = useState('')
  const [parts, setParts] = useState<PartData[]>([])
  const [catalogParts, setCatalogParts] = useState<PartData[]>([])
  const [loadingParts, setLoadingParts] = useState(false)
  const [selectedIndex, setSelectedIndex] = useState<number>(-1)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const finalizeRef = useRef<(() => void) | null>(null)

  // Client search
  const [clientSearch, setClientSearch] = useState('')
  const [clients, setClients] = useState<ClientSimple[]>([])
  const [showClientPicker, setShowClientPicker] = useState(false)

  // Seller / Employees state
  const [employees, setEmployees] = useState<EmployeeSimple[]>([])
  const [selectedSellerId, setSelectedSellerId] = useState<string>('')

  // Fetch active employees for seller dropdown
  useEffect(() => {
    if (!officeId) return
    apiFetch(`/api/employees?officeId=${officeId}&active=true`).then((res) => {
      if (res.success && Array.isArray(res.data)) {
        setEmployees(res.data)
      }
    }).catch(() => {})
  }, [officeId])

  useEffect(() => {
    if (user?.id && !selectedSellerId) {
      setSelectedSellerId(user.id)
    }
  }, [user?.id, selectedSellerId])

  // Payment (inline no painel da venda — sem modal)
  const [paymentMethod, setPaymentMethod] = useState<string>('')
  const [processing, setProcessing] = useState(false)

  // Sale history
  const [showHistory, setShowHistory] = useState(false)
  const [sales, setSales] = useState<SaleData[]>([])
  const [loadingSales, setLoadingSales] = useState(false)
  const [selectedSale, setSelectedSale] = useState<SaleData | null>(null)

  // Receipt modal
  const [showReceipt, setShowReceipt] = useState(false)
  const [receiptSale, setReceiptSale] = useState<SaleData | null>(null)

  // Repaginada PDV: troco, item avulso, sucesso pós-venda, filtros do histórico
  const [amountReceived, setAmountReceived] = useState('')
  const [showManualItem, setShowManualItem] = useState(false)
  const [manualDesc, setManualDesc] = useState('')
  const [manualQty, setManualQty] = useState('1')
  const [manualPrice, setManualPrice] = useState('')
  const [showShortcuts, setShowShortcuts] = useState(false)
  const [showSuccess, setShowSuccess] = useState(false)
  const [lastSale, setLastSale] = useState<SaleData | null>(null)
  const [lastReceived, setLastReceived] = useState(0)
  const [lastChange, setLastChange] = useState(0)
  const [historySearch, setHistorySearch] = useState('')
  const [historyStatus, setHistoryStatus] = useState('')
  const [clock, setClock] = useState('')

  // PDV turbinado: parcelas, espera, câmera, Pix MP, importar OS, fiado
  const [cardInstallments, setCardInstallments] = useState(1)
  const [lastInstallments, setLastInstallments] = useState(1)
  const [heldSales, setHeldSales] = useState<HeldSale[]>([])
  const [showHeld, setShowHeld] = useState(false)
  const [showScanner, setShowScanner] = useState(false)
  const [scannerError, setScannerError] = useState('')
  const [showPix, setShowPix] = useState(false)
  const [pixData, setPixData] = useState<PixData | null>(null)
  const [pixChecking, setPixChecking] = useState(false)
  const [showOsPicker, setShowOsPicker] = useState(false)
  const [osSearch, setOsSearch] = useState('')
  const [osList, setOsList] = useState<OsResumo[]>([])
  const [osLoading, setOsLoading] = useState(false)
  const [clientCredit, setClientCredit] = useState<ClientCredit | null>(null)

  // Client Invoice modal
  const [showClientInvoice, setShowClientInvoice] = useState(false)
  const [clientInvoiceData, setClientInvoiceData] = useState<ClientInvoiceData | null>(null)
  const [generatingNF, setGeneratingNF] = useState(false)
  // Cash Register State
  const [cashRegister, setCashRegister] = useState<{
    isOpen: boolean
    session: any | null
  }>({ isOpen: false, session: null })
  const [loadingCashRegister, setLoadingCashRegister] = useState(true)
  const [showOpenCashModal, setShowOpenCashModal] = useState(false)
  const [showCloseCashModal, setShowCloseCashModal] = useState(false)
  const [showMovementModal, setShowMovementModal] = useState(false)
  const [movementType, setMovementType] = useState<'SUPRIMENTO' | 'SANGRIA'>('SANGRIA')

  const [initialBalanceInput, setInitialBalanceInput] = useState('0')
  const [countedCashInput, setCountedCashInput] = useState('0')
  const [movementAmountInput, setMovementAmountInput] = useState('')
  const [movementDescInput, setMovementDescInput] = useState('')
  const [cashObsInput, setCashObsInput] = useState('')

  // Fetch Cash Register Status
  const fetchCashRegisterStatus = useCallback(async () => {
    if (!officeId) return
    setLoadingCashRegister(true)
    try {
      const res = await apiFetch(`/api/cash-register?officeId=${officeId}`)
      if (res.success) {
        setCashRegister({
          isOpen: !!res.isOpen,
          session: res.session || null,
        })
      }
    } catch (err) {
      console.error('Error fetching cash register status:', err)
    } finally {
      setLoadingCashRegister(false)
    }
  }, [officeId])

  useEffect(() => {
    fetchCashRegisterStatus()
  }, [fetchCashRegisterStatus])

  // Relógio do cabeçalho (atualiza a cada 20s p/ não repintar a tela toda)
  useEffect(() => {
    const tick = () => setClock(new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }))
    tick()
    const t = setInterval(tick, 20000)
    return () => clearInterval(t)
  }, [])

  // Search debounce
  const searchTimeout = useRef<NodeJS.Timeout | null>(null)

  // =============================================
  // QUICK CATALOG (Loaded when search is empty)
  // =============================================
  const fetchCatalog = useCallback(async () => {
    if (!officeId) return
    try {
      const params = new URLSearchParams({ officeId, limit: '24' })
      const res = await apiFetch(`/api/parts?${params.toString()}`)
      if (res.success && Array.isArray(res.data)) {
        setCatalogParts(res.data.filter((p: PartData) => p.quantity > 0 && !p.deleted))
      }
    } catch {
      // silently handle
    }
  }, [officeId])

  useEffect(() => {
    fetchCatalog()
  }, [fetchCatalog])

  // Global hotkeys (F2 or Ctrl+K / Cmd+K to focus search input)
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
        e.preventDefault()
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
      }
      if (e.key === 'F9') {
        e.preventDefault()
        finalizeRef.current?.()
      }
    }
    window.addEventListener('keydown', handleGlobalKeyDown)
    return () => window.removeEventListener('keydown', handleGlobalKeyDown)
  }, [])

  // =============================================
  // PARTS SEARCH WITH SMART SORTING
  // =============================================
  const fetchParts = useCallback(async (term: string) => {
    if (!officeId || !term.trim()) {
      setParts([])
      setSelectedIndex(-1)
      return
    }
    setLoadingParts(true)
    try {
      const params = new URLSearchParams({ officeId, search: term, limit: '20' })
      const res = await apiFetch(`/api/parts?${params.toString()}`)
      if (res.success && Array.isArray(res.data)) {
        const cleanTerm = term.trim().toLowerCase()
        const availableParts = res.data.filter((p: PartData) => p.quantity > 0 && !p.deleted)
        
        // Smart sort: exact SKU match first, then description starts with, then rest
        const sorted = availableParts.sort((a: PartData, b: PartData) => {
          const aExactSKU = a.sku.toLowerCase() === cleanTerm
          const bExactSKU = b.sku.toLowerCase() === cleanTerm
          if (aExactSKU && !bExactSKU) return -1
          if (!aExactSKU && bExactSKU) return 1

          const aStartDesc = a.description.toLowerCase().startsWith(cleanTerm)
          const bStartDesc = b.description.toLowerCase().startsWith(cleanTerm)
          if (aStartDesc && !bStartDesc) return -1
          if (!aStartDesc && bStartDesc) return 1

          return 0
        })

        setParts(sorted)
        setSelectedIndex(sorted.length > 0 ? 0 : -1)

        // Barcode scanner instant match check: if exact SKU match, auto-add
        const exactSkuMatch = sorted.find((p: PartData) => p.sku.toLowerCase() === cleanTerm)
        if (exactSkuMatch && sorted.length === 1) {
          addToCart(exactSkuMatch)
        }
      }
    } catch {
      // silently handle
    } finally {
      setLoadingParts(false)
    }
  }, [officeId])

  const handleSearchChange = (value: string) => {
    setSearchTerm(value)
    if (searchTimeout.current) clearTimeout(searchTimeout.current)
    searchTimeout.current = setTimeout(() => fetchParts(value), 250)
  }

  // Keyboard navigation for search dropdown
  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (parts.length === 0) return

    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSelectedIndex((prev) => (prev + 1) % parts.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSelectedIndex((prev) => (prev - 1 + parts.length) % parts.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const cleanTerm = searchTerm.trim().toLowerCase()
      const exactMatch = parts.find((p) => p.sku.toLowerCase() === cleanTerm)

      if (exactMatch) {
        addToCart(exactMatch)
      } else if (selectedIndex >= 0 && selectedIndex < parts.length) {
        addToCart(parts[selectedIndex])
      } else if (parts.length === 1) {
        addToCart(parts[0])
      }
    } else if (e.key === 'Escape') {
      setSearchTerm('')
      setParts([])
      setSelectedIndex(-1)
    }
  }

  // =============================================
  // CART OPERATIONS
  // =============================================
  const addToCart = (part: PartData) => {
    setCart(prev => {
      const existing = prev.find(item => item.partId === part.id)
      if (existing) {
        // Increment quantity
        const newQty = Math.min(existing.quantity + 1, part.quantity)
        return prev.map(item =>
          item.partId === part.id
            ? { ...item, quantity: newQty, totalPrice: newQty * item.unitPrice }
            : item
        )
      }
      return [...prev, {
        partId: part.id,
        description: part.description,
        sku: part.sku,
        quantity: 1,
        unitPrice: part.salePrice,
        totalPrice: part.salePrice,
        available: part.quantity,
        unit: part.unit,
      }]
    })
    setSearchTerm('')
    setParts([])
    setSelectedIndex(-1)
  }

  // ---------- Leitor de código de barras pela câmera ----------
  const handleScannedCode = async (code: string) => {
    setShowScanner(false)
    try {
      const params = new URLSearchParams({ officeId, search: code, limit: '5' })
      const res = await apiFetch(`/api/parts?${params.toString()}`)
      const found: PartData[] = res.success && Array.isArray(res.data)
        ? res.data.filter((p: PartData) => p.quantity > 0 && !p.deleted)
        : []
      const exact = found.find((p) => p.sku.toLowerCase() === code.toLowerCase())
      if (exact) {
        addToCart(exact)
        toast.success(`${exact.description} adicionado pela câmera`)
        return
      }
      if (found.length === 1) {
        addToCart(found[0])
        toast.success(`${found[0].description} adicionado pela câmera`)
        return
      }
      setSearchTerm(code)
      fetchParts(code)
      toast.error(`Código "${code}" não encontrado no estoque — confira a busca abaixo`)
    } catch {
      setSearchTerm(code)
      toast.error('Erro ao buscar o código lido')
    }
  }

  const openScanner = () => {
    setScannerError('')
    setShowScanner(true)
  }

  useEffect(() => {
    if (!showScanner) return
    let stream: MediaStream | null = null
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const stopTracks = () => { stream?.getTracks().forEach((t) => t.stop()) }
    const start = async () => {
      const nav = navigator as Navigator & { mediaDevices?: MediaDevices }
      if (!nav.mediaDevices?.getUserMedia) {
        setScannerError('Este navegador não permite acesso à câmera.')
        return
      }
      try {
        stream = await nav.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
      } catch {
        setScannerError('Não foi possível abrir a câmera. Verifique a permissão do navegador.')
        return
      }
      if (stopped) { stopTracks(); return }
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        try { await videoRef.current.play() } catch { /* noop */ }
      }
      const Detector = (window as unknown as {
        BarcodeDetector?: new (opts: { formats: string[] }) => {
          detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>
        }
      }).BarcodeDetector
      if (!Detector) {
        setScannerError('Leitura por câmera não suportada neste navegador. Use Chrome ou Edge — ou um leitor de código de barras USB na busca.')
        return
      }
      const detector = new Detector({ formats: ['ean_13', 'ean_8', 'code_128', 'code_39', 'upc_a', 'upc_e'] })
      const loop = async () => {
        if (stopped) return
        if (videoRef.current && videoRef.current.readyState >= 2) {
          try {
            const codes = await detector.detect(videoRef.current)
            const code = codes?.[0]?.rawValue ? String(codes[0].rawValue).trim() : ''
            if (code) {
              stopped = true
              stopTracks()
              void handleScannedCode(code)
              return
            }
          } catch { /* tenta de novo */ }
        }
        timer = setTimeout(loop, 250)
      }
      void loop()
    }
    void start()
    return () => { stopped = true; if (timer) clearTimeout(timer); stopTracks() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showScanner])

  const updateQuantity = (partId: string, newQty: number) => {
    if (newQty <= 0) {
      removeFromCart(partId)
      return
    }
    setCart(prev => prev.map(item =>
      item.partId === partId
        ? { ...item, quantity: Math.min(newQty, item.available), totalPrice: Math.min(newQty, item.available) * item.unitPrice }
        : item
    ))
  }

  const removeFromCart = (partId: string) => {
    setCart(prev => prev.filter(item => item.partId !== partId))
  }

  const clearCart = () => {
    setCart([])
    setDiscount(0)
    setDiscountType('VALUE')
    setObs('')
    setAmountReceived('')
    setCardInstallments(1)
    setClientCredit(null)
    setSelectedClientId(null)
    setSelectedClientName('')
  }

  // Preço unitário editável direto no carrinho (ex.: negociação no balcão)
  const updateUnitPrice = (partId: string, newPrice: number) => {
    const price = Math.max(0, newPrice || 0)
    setCart(prev => prev.map(item =>
      item.partId === partId
        ? { ...item, unitPrice: price, totalPrice: item.quantity * price }
        : item
    ))
  }

  // Item avulso: serviço/produto sem peça no estoque (partId null na API)
  const addManualItem = () => {
    const desc = manualDesc.trim()
    const qty = parseFloat(manualQty.replace(',', '.')) || 0
    const price = parseFloat(manualPrice.replace(',', '.')) || 0
    if (!desc || qty <= 0) {
      toast.error('Informe a descrição e uma quantidade válida')
      return
    }
    setCart(prev => [...prev, {
      partId: `avulso-${Date.now()}`,
      description: desc,
      sku: 'AVULSO',
      quantity: qty,
      unitPrice: price,
      totalPrice: qty * price,
      available: 9999,
      unit: 'un',
    }])
    setManualDesc('')
    setManualQty('1')
    setManualPrice('')
    setShowManualItem(false)
    toast.success('Item avulso adicionado à venda')
  }

  const subtotal = cart.reduce((sum, item) => sum + item.totalPrice, 0)
  const totalUnits = cart.reduce((sum, item) => sum + item.quantity, 0)
  const discountValue = calcularDescontoPDV(subtotal, discount, discountType)
  const totalAmount = Math.max(0, subtotal - discountValue)
  const receivedValue = parseFloat(amountReceived.replace(',', '.')) || 0
  const trocoInfo = calcularTroco(totalAmount, receivedValue)

  // =============================================
  // CLIENT PICKER
  // =============================================
  const fetchClients = useCallback(async (term: string) => {
    if (!officeId) return
    try {
      const params = new URLSearchParams({ officeId, search: term, limit: '10' })
      const res = await apiFetch(`/api/clients?${params.toString()}`)
      if (res.success) setClients(res.data)
    } catch {
      // silently handle
    }
  }, [officeId])

  const fetchClientCredit = useCallback(async (clientId: string) => {
    try {
      const res = await apiFetch(`/api/clients/${clientId}/credit`)
      if (res.success) setClientCredit(res.data as ClientCredit)
      else setClientCredit(null)
    } catch {
      setClientCredit(null)
    }
  }, [])

  const selectClient = (client: ClientSimple) => {
    setSelectedClientId(client.id)
    setSelectedClientName(client.name)
    setShowClientPicker(false)
    setClientSearch('')
    fetchClientCredit(client.id)
  }

  // =============================================
  // CASH REGISTER HANDLERS
  // =============================================
  const handleOpenCashRegister = async () => {
    try {
      const res = await apiFetch('/api/cash-register', {
        method: 'POST',
        body: JSON.stringify({
          officeId,
          action: 'OPEN',
          initialBalance: parseFloat(initialBalanceInput) || 0,
          obs: cashObsInput || undefined,
        }),
      })
      if (res.success) {
        setShowOpenCashModal(false)
        setCashObsInput('')
        fetchCashRegisterStatus()
      } else {
        toast.error(res.error || 'Erro ao abrir caixa')
      }
    } catch {
      toast.error('Erro de conexão ao abrir caixa')
    }
  }

  const handleCloseCashRegister = async () => {
    try {
      const res = await apiFetch('/api/cash-register', {
        method: 'POST',
        body: JSON.stringify({
          officeId,
          action: 'CLOSE',
          finalBalance: parseFloat(countedCashInput) || 0,
          obs: cashObsInput || undefined,
        }),
      })
      if (res.success) {
        setShowCloseCashModal(false)
        setCashObsInput('')
        fetchCashRegisterStatus()
        toast.success(`Caixa fechado! Saldo contado: ${formatCurrency(parseFloat(countedCashInput) || 0)}`)
      } else {
        toast.error(res.error || 'Erro ao fechar caixa')
      }
    } catch {
      toast.error('Erro de conexão ao fechar caixa')
    }
  }

  const handleCreateMovement = async () => {
    if (!movementAmountInput || parseFloat(movementAmountInput) <= 0) {
      toast.error('Informe um valor válido')
      return
    }
    try {
      const res = await apiFetch('/api/cash-register', {
        method: 'POST',
        body: JSON.stringify({
          officeId,
          action: 'MOVEMENT',
          type: movementType,
          amount: parseFloat(movementAmountInput),
          description: movementDescInput || undefined,
        }),
      })
      if (res.success) {
        setShowMovementModal(false)
        setMovementAmountInput('')
        setMovementDescInput('')
        fetchCashRegisterStatus()
      } else {
        toast.error(res.error || 'Erro ao registrar movimentação')
      }
    } catch {
      toast.error('Erro de conexão ao registrar movimentação')
    }
  }

  // =============================================
  // FINALIZE SALE
  // =============================================
  const handleFinalizeSale = async () => {
    if (cart.length === 0 || processing) return
    if (!cashRegister.isOpen) {
      toast.error('O caixa está FECHADO! Abra o caixa antes de finalizar vendas.')
      setShowOpenCashModal(true)
      return
    }
    if (paymentMethod === 'DINHEIRO' && receivedValue > 0 && receivedValue < totalAmount) {
      toast.error(`Valor recebido (${formatCurrency(receivedValue)}) é menor que o total (${formatCurrency(totalAmount)})`)
      return
    }
    if (paymentMethod === '' && selectedClientId && clientCredit?.creditLimit != null && clientCredit.disponivel != null && totalAmount > clientCredit.disponivel) {
      toast.error(`Limite de fiado excedido: disponível ${formatCurrency(clientCredit.disponivel)} (em aberto ${formatCurrency(clientCredit.emAberto)} de ${formatCurrency(clientCredit.creditLimit)})`)
      return
    }

    setProcessing(true)
    try {
      const res = await apiFetch('/api/sales', {
        method: 'POST',
        body: JSON.stringify({
          officeId,
          clientId: selectedClientId,
          sellerId: selectedSellerId || user?.id,
          discount: discountValue,
          paymentMethod: paymentMethod || undefined,
          installments: paymentMethod === 'CARTAO' ? cardInstallments : undefined,
          obs: obs || null,
          items: cart.map(item => ({
            partId: item.partId.startsWith('avulso') ? null : item.partId,
            description: item.description,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
          })),
        }),
      })

      if (res.success) {
        setLastSale(res.data as SaleData)
        setLastReceived(receivedValue)
        setLastChange(paymentMethod === 'DINHEIRO' ? trocoInfo.troco : 0)
        setLastInstallments(paymentMethod === 'CARTAO' ? cardInstallments : 1)
        setShowSuccess(true)
        clearCart()
        setPaymentMethod('')
        fetchCashRegisterStatus()
        fetchCatalog()
      } else {
        toast.error(res.error || 'Erro ao finalizar venda')
      }
    } catch {
      toast.error('Erro de conexão com o servidor')
    } finally {
      setProcessing(false)
    }
  }

  useEffect(() => {
    finalizeRef.current = handleFinalizeSale
  })

  // ---------- Venda em espera (segurar / recuperar) ----------
  useEffect(() => {
    if (!officeId) return
    try {
      const raw = localStorage.getItem(`kiteos-pdv-espera-${officeId}`)
      if (raw) setHeldSales(JSON.parse(raw) as HeldSale[])
    } catch { /* ignora */ }
  }, [officeId])

  const persistHeld = (list: HeldSale[]) => {
    setHeldSales(list)
    try { localStorage.setItem(`kiteos-pdv-espera-${officeId}`, JSON.stringify(list)) } catch { /* ignora */ }
  }

  const snapshotCurrentSale = (): HeldSale => ({
    id: `held-${Date.now()}`,
    at: new Date().toISOString(),
    label: montarRotuloEspera(selectedClientName || null, new Date()),
    items: cart,
    discount,
    discountType,
    obs,
    clientId: selectedClientId,
    clientName: selectedClientName,
    sellerId: selectedSellerId,
  })

  const holdCurrentSale = () => {
    if (cart.length === 0) return
    const held = snapshotCurrentSale()
    persistHeld([...heldSales, held])
    clearCart()
    setPaymentMethod('')
    toast.success(`Venda em espera guardada (${held.label})`)
  }

  const loadHeldSale = (held: HeldSale) => {
    let base = heldSales
    if (cart.length > 0) base = [...base, snapshotCurrentSale()]
    setCart(held.items)
    setDiscount(held.discount)
    setDiscountType(held.discountType)
    setObs(held.obs)
    setSelectedClientId(held.clientId)
    setSelectedClientName(held.clientName)
    if (held.sellerId) setSelectedSellerId(held.sellerId)
    setAmountReceived('')
    persistHeld(base.filter((h) => h.id !== held.id))
    setShowHeld(false)
    if (held.clientId) fetchClientCredit(held.clientId)
    else setClientCredit(null)
    toast.success('Venda recuperada da espera')
  }

  const deleteHeldSale = (id: string) => {
    persistHeld(heldSales.filter((h) => h.id !== id))
  }

  // ---------- PIX via Mercado Pago (QR + copia e cola) ----------
  const checkPixStatus = async () => {
    if (!pixData || pixChecking) return
    setPixChecking(true)
    try {
      const res = await apiFetch(`/api/mercadopago/payment-status?saleId=${pixData.saleId}&refresh=true`)
      if (res.success && res.data?.status === 'PAGA') {
        setShowPix(false)
        setLastSale({ ...pixData.sale, status: 'PAGA', paymentMethod: 'PIX', paidAt: new Date().toISOString() })
        setLastReceived(0)
        setLastChange(0)
        setLastInstallments(1)
        setShowSuccess(true)
        setPixData(null)
        clearCart()
        setPaymentMethod('')
        fetchCashRegisterStatus()
        fetchCatalog()
        toast.success('PIX aprovado! Venda finalizada.')
      }
    } catch {
      // segue aguardando o próximo ciclo
    } finally {
      setPixChecking(false)
    }
  }

  useEffect(() => {
    if (!showPix || !pixData) return
    const t = setInterval(() => { void checkPixStatus() }, 4000)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showPix, pixData?.saleId])

  const handleGeneratePix = async () => {
    if (cart.length === 0 || processing) return
    if (!cashRegister.isOpen) {
      toast.error('O caixa está FECHADO! Abra o caixa antes de finalizar vendas.')
      setShowOpenCashModal(true)
      return
    }
    if (selectedClientId && clientCredit?.creditLimit != null && clientCredit.disponivel != null && totalAmount > clientCredit.disponivel && paymentMethod === '') {
      toast.error(`Limite de fiado excedido: disponível ${formatCurrency(clientCredit.disponivel)}`)
      return
    }
    setProcessing(true)
    try {
      const cfg = await apiFetch(`/api/mercadopago/config?officeId=${officeId}`)
      if (!(cfg.success && cfg.data?.enabled && cfg.data?.configured)) {
        toast.error('Mercado Pago da oficina não configurado (Perfil da Oficina → Mercado Pago). Sem isso, finalize como PIX manual.')
        return
      }
      // Cria a venda em aberto; o polling do pagamento baixa para PAGA
      const saleRes = await apiFetch('/api/sales', {
        method: 'POST',
        body: JSON.stringify({
          officeId,
          clientId: selectedClientId,
          sellerId: selectedSellerId || user?.id,
          discount: discountValue,
          obs: obs || null,
          items: cart.map(item => ({
            partId: item.partId.startsWith('avulso') ? null : item.partId,
            description: item.description,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
          })),
        }),
      })
      if (!saleRes.success) {
        toast.error(saleRes.error || 'Erro ao criar a venda do PIX')
        return
      }
      const sale = saleRes.data as SaleData
      const pixRes = await apiFetch('/api/mercadopago/create-payment', {
        method: 'POST',
        body: JSON.stringify({ officeId, saleId: sale.id, paymentMethod: 'PIX' }),
      })
      if (!pixRes.success || !pixRes.data?.mpQrCode) {
        toast.error(pixRes.error || 'Não foi possível gerar o PIX')
        toast.info(`A venda ${sale.number} ficou em aberto no histórico.`)
        clearCart()
        setPaymentMethod('')
        fetchCashRegisterStatus()
        fetchCatalog()
        return
      }
      setPixData({
        saleId: sale.id,
        number: sale.number,
        amount: totalAmount,
        qrCode: pixRes.data.mpQrCode,
        qrCodeBase64: pixRes.data.mpQrCodeBase64 || null,
        sale,
      })
      setShowPix(true)
    } catch {
      toast.error('Erro de conexão ao gerar o PIX')
    } finally {
      setProcessing(false)
    }
  }

  // ---------- Importar itens da OS ----------
  const fetchOsList = useCallback(async (term: string) => {
    if (!officeId) return
    setOsLoading(true)
    try {
      const params = new URLSearchParams({ officeId, limit: '20' })
      if (term.trim()) params.set('search', term.trim())
      const res = await apiFetch(`/api/service-orders?${params.toString()}`)
      if (res.success && Array.isArray(res.data)) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        setOsList(res.data.map((os: any) => ({
          id: os.id,
          number: os.number,
          status: os.status || '',
          clientName: os.client?.name || 'Consumidor',
          vehicle: [os.vehicle?.plate, os.vehicle?.model].filter(Boolean).join(' · '),
          total: Array.isArray(os.items)
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            ? os.items.reduce((acc: number, it: any) => acc + Number(it.totalPrice || 0), 0)
            : 0,
        })))
      }
    } catch {
      setOsList([])
    } finally {
      setOsLoading(false)
    }
  }, [officeId])

  const openOsPicker = () => {
    setShowOsPicker(true)
    fetchOsList(osSearch)
  }

  const importFromOs = async (os: OsResumo) => {
    if (cart.length > 0 && !window.confirm('Substituir a venda atual pelos itens desta OS? (Use "Segurar" para guardar a venda atual)')) return
    try {
      const res = await apiFetch(`/api/service-orders/${os.id}`)
      if (!res.success) {
        toast.error(res.error || 'Erro ao abrir a OS')
        return
      }
      const detail = res.data
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rawItems: any[] = Array.isArray(detail.items) ? detail.items : []
      if (rawItems.length === 0) {
        toast.error('Esta OS não tem itens para importar')
        return
      }
      let semEstoque = 0
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const mapped: CartItem[] = await Promise.all(rawItems.map(async (it: any, idx: number) => {
        const qty = Number(it.quantity) || 1
        const price = Number(it.unitPrice) || 0
        if (it.type === 'PECA' && it.partId) {
          const partRes = await apiFetch(`/api/parts/${it.partId}`)
          if (partRes.success && partRes.data) {
            const part = partRes.data as PartData
            const unitPrice = price || Number(part.salePrice) || 0
            return {
              partId: part.id,
              description: it.description || part.description,
              sku: part.sku,
              quantity: qty,
              unitPrice,
              totalPrice: qty * unitPrice,
              available: Number(part.quantity) || 9999,
              unit: part.unit || 'UN',
            }
          }
          semEstoque++
        }
        return {
          partId: `avulso-${Date.now()}-${idx}`,
          description: it.description || 'Item da OS',
          sku: 'AVULSO',
          quantity: qty,
          unitPrice: price,
          totalPrice: qty * price,
          available: 9999,
          unit: 'un',
        }
      }))
      setCart(mapped)
      setDiscount(0)
      setDiscountType('VALUE')
      if (detail.client?.id) {
        setSelectedClientId(detail.client.id)
        setSelectedClientName(detail.client.name || '')
        setClientCredit(null)
        fetchClientCredit(detail.client.id)
      }
      setObs(`Venda referente à OS ${detail.number || os.number}`)
      setShowOsPicker(false)
      toast.success(`${mapped.length} ${mapped.length === 1 ? 'item' : 'itens'} da OS ${detail.number || os.number} importados${semEstoque ? ` (${semEstoque} sem baixa de estoque)` : ''}`)
    } catch {
      toast.error('Erro de conexão ao importar a OS')
    }
  }


 // =============================================
  // SALE HISTORY
  // =============================================
  const fetchSales = useCallback(async () => {
    if (!officeId) return
    setLoadingSales(true)
    try {
      const params = new URLSearchParams({ officeId, limit: '100' })
      if (historyStatus) params.set('status', historyStatus)
      if (historySearch.trim()) params.set('search', historySearch.trim())
      const res = await apiFetch(`/api/sales?${params.toString()}`)
      if (res.success) setSales(res.data)
    } catch {
      // silently handle
    } finally {
      setLoadingSales(false)
    }
  }, [officeId, historySearch, historyStatus])

  // Refiltra o histórico (com debounce) ao digitar/escolher status
  useEffect(() => {
    if (!showHistory) return
    const t = setTimeout(() => fetchSales(), 300)
    return () => clearTimeout(t)
  }, [fetchSales, showHistory])

  const fetchSaleDetail = async (id: string) => {
    try {
      const res = await apiFetch(`/api/sales/${id}`)
      if (res.success) setSelectedSale(res.data)
    } catch {
      // silently handle
    }
  }

  const handleCancelSale = async (saleId: string) => {
    if (!confirm('Deseja realmente cancelar esta venda? O estoque será devolvido.')) return
    try {
      const res = await apiFetch(`/api/sales/${saleId}`, {
        method: 'PUT',
        body: JSON.stringify({ status: 'CANCELADA' }),
      })
      if (res.success) {
        fetchSales()
        setSelectedSale(null)
      } else {
        toast.error(res.error || 'Erro ao cancelar venda')
      }
    } catch {
      toast.error('Erro de conexão')
    }
  }

  const handlePaySale = async (saleId: string, method: string) => {
    try {
      const res = await apiFetch(`/api/sales/${saleId}`, {
        method: 'PUT',
        body: JSON.stringify({ status: 'PAGA', paymentMethod: method }),
      })
      if (res.success) {
        fetchSales()
        if (selectedSale?.id === saleId) {
          setSelectedSale(res.data)
        }
      } else {
        toast.error(res.error || 'Erro ao registrar pagamento')
      }
    } catch {
      toast.error('Erro de conexão')
    }
  }

  // Show sale receipt modal
  const handleShowReceipt = (sale: SaleData) => {
    setReceiptSale(sale)
    setShowReceipt(true)
  }

  // Emit NF for a sale
  const handleEmitNF = async (sale: SaleData) => {
    if (!officeId) return
    setGeneratingNF(true)
    try {
      const res = await apiFetch('/api/client-invoices', {
        method: 'POST',
        body: JSON.stringify({
          officeId,
          type: 'VENDA',
          saleId: sale.id,
        }),
      })
      if (res.success && res.data) {
        // Fetch full invoice with office info for the document
        const detailRes = await apiFetch(`/api/client-invoices/${res.data.id}?officeId=${officeId}`)
        if (detailRes.success && detailRes.data) {
          setClientInvoiceData(detailRes.data as ClientInvoiceData)
          setShowClientInvoice(true)
        }
      } else {
        toast.error(res.error || 'Erro ao emitir nota fiscal')
      }
    } catch {
      toast.error('Erro de conexão ao emitir nota fiscal')
    } finally {
      setGeneratingNF(false)
    }
  }

   // Totais do histórico (sobre a página carregada)
  const historySumPagas = sales.filter((s) => s.status === 'PAGA').reduce((acc, s) => acc + Number(s.totalAmount || 0), 0)
  const historyAbertas = sales.filter((s) => s.status === 'ABERTA')
  const historySumAbertas = historyAbertas.reduce((acc, s) => acc + Number(s.totalAmount || 0), 0)

 // =============================================
  // HISTORY VIEW
  // =============================================
  if (showHistory) {
    return (
    <>
      <div className="p-4 md:p-6 space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" onClick={() => { setShowHistory(false); setSelectedSale(null) }} className="gap-1">
              <ArrowLeft className="w-4 h-4" /> Voltar ao PDV
            </Button>
            <h1 className="text-2xl font-bold text-zinc-900">Histórico de Vendas</h1>
          </div>
          <Button variant="outline" size="sm" onClick={() => fetchSales()} className="gap-1">
            <Receipt className="w-3.5 h-3.5" /> Atualizar
          </Button>
        </div>

        {/* KPIs do histórico */}
        <div className="grid grid-cols-3 gap-3">
          <Card className="border-zinc-200/60">
            <CardContent className="pt-3 pb-2.5 text-center">
              <p className="text-lg font-bold text-emerald-700 truncate">{formatCurrency(historySumPagas)}</p>
              <p className="text-[10px] text-zinc-500 uppercase tracking-wide">Vendido (pagas)</p>
            </CardContent>
          </Card>
          <Card className="border-zinc-200/60">
            <CardContent className="pt-3 pb-2.5 text-center">
              <p className="text-lg font-bold text-amber-700 truncate">{formatCurrency(historySumAbertas)}</p>
              <p className="text-[10px] text-zinc-500 uppercase tracking-wide">Em aberto · {historyAbertas.length}</p>
            </CardContent>
          </Card>
          <Card className="border-zinc-200/60">
            <CardContent className="pt-3 pb-2.5 text-center">
              <p className="text-lg font-bold text-zinc-900">{sales.length}</p>
              <p className="text-[10px] text-zinc-500 uppercase tracking-wide">Vendas na tela</p>
            </CardContent>
          </Card>
        </div>

        {!selectedSale && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Buscar por nº da venda, cliente, vendedor ou observação..."
                className="pl-9"
              />
            </div>
            <div className="flex items-center gap-1.5">
              {([
                ['', 'Todas'],
                ['ABERTA', 'Abertas'],
                ['PAGA', 'Pagas'],
                ['CANCELADA', 'Canceladas'],
              ] as const).map(([valor, rotulo]) => (
                <button
                  key={valor || 'todas'}
                  type="button"
                  onClick={() => setHistoryStatus(valor)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${historyStatus === valor ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-zinc-600 border-zinc-200 hover:border-emerald-300'}`}
                >
                  {rotulo}
                </button>
              ))}
            </div>
          </div>
        )}

        {selectedSale ? (
          <Card className="border-zinc-200/60">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-lg">Venda {selectedSale.number}</CardTitle>
                  <p className="text-sm text-zinc-500">{formatDate(selectedSale.createdAt)}</p>
                </div>
                <Badge variant="outline" className={STATUS_CONFIG[selectedSale.status]?.color || ''}>
                  {STATUS_CONFIG[selectedSale.status]?.label || selectedSale.status}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {selectedSale.client && (
                <div className="flex items-center gap-2 text-sm">
                  <User className="w-4 h-4 text-zinc-400" />
                  <span className="text-zinc-700">{selectedSale.client.name}</span>
                  {selectedSale.client.cpfCnpj && (
                    <span className="text-zinc-500">({formatCPFCNPJ(selectedSale.client.cpfCnpj)})</span>
                  )}
                </div>
              )}
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Item</TableHead>
                    <TableHead className="text-center">Qtd</TableHead>
                    <TableHead className="text-right">Unitário</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {selectedSale.items.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="font-medium text-zinc-900">{item.description}</TableCell>
                      <TableCell className="text-center">{item.quantity}</TableCell>
                      <TableCell className="text-right">{formatCurrency(item.unitPrice)}</TableCell>
                      <TableCell className="text-right font-medium">{formatCurrency(item.totalPrice)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <div className="flex justify-end">
                <div className="w-64 space-y-1">
                  {selectedSale.discount > 0 && (
                    <div className="flex justify-between text-sm">
                      <span className="text-zinc-500">Desconto</span>
                      <span className="text-red-600">-{formatCurrency(selectedSale.discount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-bold text-lg">
                    <span>Total</span>
                    <span className="text-emerald-700">{formatCurrency(selectedSale.totalAmount)}</span>
                  </div>
                  {selectedSale.paymentMethod && (
                    <div className="flex justify-between text-sm">
                      <span className="text-zinc-500">Pagamento</span>
                      <span>{rotuloPagamento(selectedSale.paymentMethod)}</span>
                    </div>
                  )}
                </div>
              </div>
              {selectedSale.status === 'ABERTA' && (
                <div className="flex gap-2 pt-2">
                  <Button
                    onClick={() => handlePaySale(selectedSale.id, 'DINHEIRO')}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
                    size="sm"
                  >
                    <Banknote className="w-4 h-4" /> Dinheiro
                  </Button>
                  <Button
                    onClick={() => handlePaySale(selectedSale.id, 'PIX')}
                    className="bg-blue-600 hover:bg-blue-700 text-white gap-1"
                    size="sm"
                  >
                    <QrCode className="w-4 h-4" /> PIX
                  </Button>
                  <Button
                    onClick={() => handlePaySale(selectedSale.id, 'CARTAO')}
                    className="bg-purple-600 hover:bg-purple-700 text-white gap-1"
                    size="sm"
                  >
                    <CreditCard className="w-4 h-4" /> Cartão
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => handleCancelSale(selectedSale.id)}
                    className="text-red-600 border-red-200 hover:bg-red-50 gap-1"
                    size="sm"
                  >
                    <Trash2 className="w-4 h-4" /> Cancelar
                  </Button>
                </div>
              )}
              {selectedSale.status === 'PAGA' && (
                <div className="flex gap-2 pt-2">
                  <Button
                    variant="outline"
                    onClick={() => handleShowReceipt(selectedSale)}
                    className="gap-1 border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                    size="sm"
                  >
                    <Printer className="w-4 h-4" /> Ver Recibo
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => handleEmitNF(selectedSale)}
                    disabled={generatingNF}
                    className="gap-1 border-amber-200 text-amber-700 hover:bg-amber-50"
                    size="sm"
                  >
                    {generatingNF ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />} Emitir Nota Fiscal
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => handleCancelSale(selectedSale.id)}
                    className="text-red-600 border-red-200 hover:bg-red-50 gap-1"
                    size="sm"
                  >
                    <Trash2 className="w-4 h-4" /> Cancelar Venda
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        ) : (
          <Card className="border-zinc-200/60">
            <CardContent className="p-0">
              {loadingSales ? (
                <div className="flex items-center justify-center py-16">
                  <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
                  <span className="ml-2 text-zinc-500">Carregando vendas...</span>
                </div>
              ) : sales.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16">
                  <Receipt className="w-12 h-12 text-zinc-300 mb-3" />
                  <p className="text-zinc-500">Nenhuma venda registrada</p>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Número</TableHead>
                      <TableHead>Cliente</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Pagamento</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                      <TableHead>Data</TableHead>
                      <TableHead className="text-right">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sales.map((sale) => (
                      <TableRow key={sale.id} className="cursor-pointer hover:bg-emerald-50/50" onClick={() => fetchSaleDetail(sale.id)}>
                        <TableCell className="font-medium text-zinc-900">{sale.number}</TableCell>
                        <TableCell className="text-zinc-600">{sale.client?.name || 'Consumidor'}</TableCell>
                        <TableCell>
                          <Badge variant="outline" className={STATUS_CONFIG[sale.status]?.color || ''}>
                            {STATUS_CONFIG[sale.status]?.label || sale.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-zinc-600">{rotuloPagamento(sale.paymentMethod)}</TableCell>
                        <TableCell className="text-right font-medium text-emerald-700">{formatCurrency(sale.totalAmount)}</TableCell>
                        <TableCell className="text-zinc-500 text-sm">{formatDate(sale.createdAt)}</TableCell>
                        <TableCell className="text-right">
                          <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={(e) => { e.stopPropagation(); fetchSaleDetail(sale.id) }}>
                            <ChevronRight className="w-4 h-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {/* Receipt Modal */}
      <Dialog open={showReceipt} onOpenChange={setShowReceipt}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto flex flex-col items-center">
          <DialogHeader>
            <DialogTitle>Recibo de Venda</DialogTitle>
          </DialogHeader>
          {receiptSale && authOffice && (
            <PdvReceipt
              sale={receiptSale}
              office={{
                name: authOffice.name || 'KiteOS',
                cnpj: authOffice.cnpj || '',
                email: authOffice.email || '',
                phone: authOffice.phone,
                address: authOffice.address,
                city: authOffice.city,
                state: authOffice.state,
                logo: authOffice.logo,
              }}
              onClose={() => setShowReceipt(false)}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Client Invoice Modal */}
      <Dialog open={showClientInvoice} onOpenChange={setShowClientInvoice}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Nota Fiscal de Venda</DialogTitle>
          </DialogHeader>
          {clientInvoiceData && (
            <ClientInvoiceDoc
              invoice={clientInvoiceData}
              onClose={() => setShowClientInvoice(false)}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
    )
  }

  // =============================================
  // PDV MAIN VIEW
  // =============================================
  return (
    <div className="h-screen flex flex-col bg-zinc-50 overflow-hidden">
      {/* Top Bar */}
      <div className="bg-zinc-900 text-white px-4 py-2.5 flex items-center justify-between shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 flex items-center justify-center shrink-0">
              <ShoppingCart className="w-5 h-5 text-emerald-400" />
            </div>
            <div className="leading-tight">
              <h1 className="font-bold text-base">PDV</h1>
              <p className="text-[11px] text-zinc-400">Frente de caixa{clock ? ` · ${clock}` : ''}</p>
            </div>
          </div>

          {/* Status do caixa */}
          {loadingCashRegister ? (
            <span className="flex items-center gap-1.5 text-xs text-zinc-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Caixa...
            </span>
          ) : cashRegister.isOpen ? (
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="bg-emerald-500/15 text-emerald-300 border-emerald-500/30 font-semibold text-xs gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                Caixa aberto
              </Badge>
              <Button
                variant="outline"
                size="sm"
                onClick={() => { setMovementType('SANGRIA'); setShowMovementModal(true) }}
                className="h-7 text-xs bg-transparent border-zinc-700 text-zinc-200 hover:bg-zinc-800 hover:text-white gap-1"
              >
                <Wallet className="w-3.5 h-3.5" /> Sangria / Aporte
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowCloseCashModal(true)}
                className="h-7 text-xs bg-transparent border-zinc-700 text-zinc-200 hover:bg-zinc-800 hover:text-white"
              >
                Fechar caixa
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="bg-red-500/15 text-red-300 border-red-500/30 font-semibold text-xs gap-1.5">
                <span className="w-2 h-2 rounded-full bg-red-400"></span>
                Caixa fechado
              </Badge>
              <Button
                size="sm"
                onClick={() => setShowOpenCashModal(true)}
                className="h-7 text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
              >
                Abrir caixa
              </Button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowShortcuts(true)}
            className="gap-1.5 text-zinc-300 hover:text-white hover:bg-zinc-800"
            title="Atalhos de teclado"
          >
            <Keyboard className="w-4 h-4" /> <span className="hidden sm:inline">Atalhos</span>
          </Button>
          <Button
            size="sm"
            onClick={() => { setShowHistory(true); fetchSales() }}
            className="gap-1.5 bg-zinc-800 hover:bg-zinc-700 text-white border border-zinc-700"
          >
            <Receipt className="w-3.5 h-3.5" /> Histórico
          </Button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden min-h-0">
        {/* Left: Busca + Catálogo */}
        <div className="flex-1 min-w-0 flex flex-col p-4 lg:overflow-y-auto">
          {/* Search bar */}
          <div className="flex gap-2 mb-3 shrink-0">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-zinc-400" />
            <Input
              ref={searchInputRef}
              placeholder="Buscar peça por nome, SKU ou código de barras..."
              value={searchTerm}
              onChange={(e) => handleSearchChange(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              className="pl-11 pr-24 h-12 text-base rounded-xl border-zinc-300 focus:border-emerald-500 focus:ring-emerald-500 shadow-sm bg-white"
              autoFocus
            />
            <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 text-[10px] font-semibold text-zinc-500 bg-zinc-100 border border-zinc-200 rounded">F9 pagar</kbd>
              <kbd className="px-1.5 py-0.5 text-[10px] font-semibold text-zinc-500 bg-zinc-100 border border-zinc-200 rounded">F2 buscar</kbd>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={openScanner}
            className="h-12 w-12 shrink-0 rounded-xl border-zinc-300 bg-white hover:border-emerald-400 hover:text-emerald-700"
            title="Ler código de barras com a câmera"
          >
            <Camera className="w-5 h-5" />
          </Button>
          </div>

          {/* Search Results Dropdown */}
          {searchTerm && (
            <div className="mb-4 max-h-96 overflow-y-auto rounded-xl border border-emerald-200 bg-white shadow-lg flex flex-col divide-y divide-zinc-100 shrink-0">
              {loadingParts ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="w-5 h-5 animate-spin text-emerald-600" />
                  <span className="ml-2 text-sm text-zinc-500">Buscando no estoque...</span>
                </div>
              ) : parts.length === 0 ? (
                <div className="py-8 text-center text-zinc-400 text-sm">
                  Nenhuma peça encontrada para &quot;<span className="font-semibold text-zinc-700">{searchTerm}</span>&quot;
                </div>
              ) : (
                <>
                  <div className="px-3 py-1.5 bg-zinc-50 text-[11px] font-semibold text-zinc-500 uppercase tracking-wider flex justify-between">
                    <span>{parts.length} resultado(s) encontrado(s)</span>
                    <span className="hidden sm:inline">Use ↑↓ para selecionar e ↵ Enter para adicionar</span>
                  </div>
                  {parts.map((part, index) => {
                    const isSelected = index === selectedIndex
                    const isLowStock = part.quantity <= (part.minQuantity || 0)
                    return (
                      <button
                        key={part.id}
                        onClick={() => addToCart(part)}
                        onMouseEnter={() => setSelectedIndex(index)}
                        className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-all ${
                          isSelected
                            ? 'bg-emerald-50/90 text-emerald-950 font-medium ring-1 ring-inset ring-emerald-400'
                            : 'hover:bg-zinc-50 text-zinc-800'
                        }`}
                      >
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${isSelected ? 'bg-emerald-200/60 text-emerald-800' : 'bg-zinc-100 text-zinc-500'}`}>
                          <Package className="w-4 h-4" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-zinc-900 truncate text-sm">{part.description}</span>
                            <Badge variant="outline" className="font-mono text-[10px] px-1.5 py-0 bg-zinc-50 border-zinc-200 shrink-0">
                              SKU: {part.sku}
                            </Badge>
                            {part.location && (
                              <Badge variant="outline" className="text-[10px] px-1.5 py-0 bg-blue-50 text-blue-700 border-blue-200 shrink-0">
                                {part.location}
                              </Badge>
                            )}
                          </div>
                          <div className="flex items-center gap-3 text-xs text-zinc-500 mt-0.5">
                            <span className={`font-medium ${isLowStock ? 'text-amber-600' : 'text-zinc-600'}`}>
                              Estoque: {part.quantity} {part.unit} {isLowStock && '(Baixo)'}
                            </span>
                            {part.ncm && <span>NCM: {part.ncm}</span>}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-bold text-emerald-700 text-base">{formatCurrency(part.salePrice)}</p>
                        </div>
                        <div className={`p-1 rounded-md shrink-0 ${isSelected ? 'bg-emerald-600 text-white' : 'text-zinc-300'}`}>
                          <Plus className="w-4 h-4" />
                        </div>
                      </button>
                    )
                  })}
                  <div className="px-3 py-1.5 bg-zinc-50 text-[11px] text-zinc-400 flex items-center justify-between border-t border-zinc-100">
                    <div className="flex gap-3">
                      <span><kbd className="px-1 py-0.5 bg-white border rounded">↵ Enter</kbd> Adicionar</span>
                      <span><kbd className="px-1 py-0.5 bg-white border rounded">↑↓</kbd> Navegar</span>
                      <span><kbd className="px-1 py-0.5 bg-white border rounded">Esc</kbd> Limpar</span>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Catálogo rápido (sempre visível, mesmo com itens no carrinho) */}
          {!searchTerm && (
            <div className="flex flex-col min-h-0">
              <div className="mb-3 flex items-center justify-between gap-2 flex-wrap shrink-0">
                <span className="text-xs font-bold text-zinc-500 uppercase tracking-wider flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-emerald-600" /> Catálogo rápido · Peças em estoque
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-zinc-400 hidden md:inline">Clique para adicionar</span>
                  <Button type="button" variant="outline" size="sm" onClick={() => setShowManualItem(true)} className="h-7 text-xs gap-1 border-emerald-200 text-emerald-700 hover:bg-emerald-50">
                    <Plus className="w-3.5 h-3.5" /> Item avulso
                  </Button>
                </div>
              </div>
              {catalogParts.length === 0 ? (
                <div className="flex flex-col items-center justify-center flex-1 py-14 text-zinc-300">
                  <ShoppingCart className="w-14 h-14 mb-3 text-zinc-200" />
                  <p className="text-sm font-medium text-zinc-400">Nenhuma peça em estoque</p>
                  <p className="text-xs text-zinc-400 mb-3">Cadastre peças no Estoque ou venda um item avulso</p>
                  <Button type="button" variant="outline" size="sm" onClick={() => setShowManualItem(true)} className="gap-1 text-emerald-700 border-emerald-200 hover:bg-emerald-50">
                    <Plus className="w-4 h-4" /> Adicionar item avulso
                  </Button>
                </div>
              ) : (
                <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-2.5 pb-2 content-start">
                  {catalogParts.map((part) => {
                    const inCartQty = cart.find((i) => i.partId === part.id)?.quantity || 0
                    const isLowStock = part.quantity <= (part.minQuantity || 0)
                    return (
                      <button
                        key={part.id}
                        onClick={() => addToCart(part)}
                        className="relative flex flex-col justify-between p-3 rounded-xl border border-zinc-200/80 bg-white hover:border-emerald-300 hover:shadow-md hover:-translate-y-0.5 transition-all text-left group min-h-[104px]"
                      >
                        {inCartQty > 0 && (
                          <span className="absolute -top-1.5 -right-1.5 z-10 px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold shadow">
                            ×{inCartQty} no carrinho
                          </span>
                        )}
                        <div>
                          <div className="flex items-center justify-between mb-1.5 gap-1">
                            <Badge variant="outline" className="font-mono text-[9px] px-1 py-0 text-zinc-500 border-zinc-200">
                              {part.sku}
                            </Badge>
                            <span className={`text-[10px] font-medium ${isLowStock ? 'text-amber-600' : 'text-zinc-400'}`}>
                              {isLowStock ? `Baixo: ${part.quantity}` : `Disp: ${part.quantity}`} {part.unit}
                            </span>
                          </div>
                          <p className="font-medium text-zinc-900 text-xs leading-snug line-clamp-2 group-hover:text-emerald-700 transition-colors">
                            {part.description}
                          </p>
                        </div>
                        <div className="flex items-center justify-between mt-2 pt-2 border-t border-zinc-100">
                          <span className="font-bold text-emerald-700 text-sm">{formatCurrency(part.salePrice)}</span>
                          <span className="w-6 h-6 rounded-full bg-emerald-50 text-emerald-600 group-hover:bg-emerald-600 group-hover:text-white flex items-center justify-center transition-colors shrink-0">
                            <Plus className="w-3.5 h-3.5" />
                          </span>
                        </div>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Venda atual (itens + desconto + pagamento inline) */}
        <div className="w-full lg:w-[400px] shrink-0 border-t lg:border-t-0 lg:border-l border-zinc-200 bg-white flex flex-col lg:overflow-hidden">
          <div className="px-4 py-3 border-b border-zinc-100 flex items-center justify-between shrink-0">
            <h2 className="font-semibold text-zinc-900 flex items-center gap-2">
              <Receipt className="w-4 h-4 text-emerald-600" />
              Venda atual
              {cart.length > 0 && (
                <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]">
                  {totalUnits} {totalUnits === 1 ? 'item' : 'itens'}
                </Badge>
              )}
            </h2>
            <Button variant="ghost" size="sm" onClick={clearCart} disabled={cart.length === 0} className="h-7 text-xs text-zinc-500 hover:text-red-600 gap-1">
              <Eraser className="w-3.5 h-3.5" /> Limpar
            </Button>
          </div>

          <div className="flex-1 lg:overflow-y-auto lg:min-h-0 p-4 space-y-4">
            {/* Ações rápidas: segurar / em espera / importar OS */}
            <div className="grid grid-cols-3 gap-1.5">
              <Button type="button" variant="outline" size="sm" onClick={holdCurrentSale} disabled={cart.length === 0} className="h-8 text-xs gap-1 border-zinc-200 hover:border-amber-300 hover:bg-amber-50" title="Guardar esta venda e atender outro cliente">
                <Pause className="w-3.5 h-3.5" /> Segurar
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => setShowHeld(true)} className="h-8 text-xs gap-1 border-zinc-200 hover:border-emerald-300 hover:bg-emerald-50" title="Vendas guardadas em espera">
                <Clock className="w-3.5 h-3.5" /> Em espera
                {heldSales.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold leading-none">{heldSales.length}</span>
                )}
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={openOsPicker} className="h-8 text-xs gap-1 border-zinc-200 hover:border-blue-300 hover:bg-blue-50" title="Importar itens de uma ordem de serviço">
                <ClipboardList className="w-3.5 h-3.5" /> Importar OS
              </Button>
            </div>
            {/* Cliente */}
            {selectedClientId ? (
              <>
                <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                  <User className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="text-emerald-800 font-medium text-sm flex-1 truncate">{selectedClientName}</span>
                  <button onClick={() => { setSelectedClientId(null); setSelectedClientName(''); setClientCredit(null) }} className="text-emerald-400 hover:text-red-500 shrink-0" title="Remover cliente">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                {clientCredit?.creditLimit != null && (
                  <p className={`text-xs -mt-2 ${paymentMethod === '' && clientCredit.disponivel != null && totalAmount > clientCredit.disponivel ? 'text-red-600 font-semibold' : 'text-zinc-500'}`}>
                    Fiado em aberto: {formatCurrency(clientCredit.emAberto)} · limite {formatCurrency(clientCredit.creditLimit)} · disponível {formatCurrency(clientCredit.disponivel ?? 0)}
                  </p>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={() => setShowClientPicker(true)}
                className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-dashed border-zinc-300 text-sm text-zinc-500 hover:border-emerald-400 hover:text-emerald-700 hover:bg-emerald-50/50 transition-colors"
              >
                <UserPlus className="w-4 h-4" /> Adicionar cliente (opcional)
              </button>
            )}

            {/* Vendedor */}
            <div className="flex items-center gap-2">
              <Label className="text-xs text-zinc-500 shrink-0 flex items-center gap-1">
                <User className="w-3.5 h-3.5" /> Vendedor
              </Label>
              {employees.length > 0 ? (
                <select
                  value={selectedSellerId || user?.id || ''}
                  onChange={(e) => setSelectedSellerId(e.target.value)}
                  className="flex-1 min-w-0 h-9 rounded-lg bg-zinc-50 border border-zinc-200 px-2 text-sm font-medium text-zinc-800 outline-none cursor-pointer focus:border-emerald-500"
                >
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>{emp.name}</option>
                  ))}
                </select>
              ) : (
                <span className="text-sm font-medium text-zinc-800 truncate">{user?.name || 'Operador'}</span>
              )}
            </div>

            {/* Itens do carrinho */}
            <div className="space-y-2">
              <Label className="text-xs text-zinc-500">Itens da venda</Label>
              {cart.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-8 rounded-xl border border-dashed border-zinc-200 text-zinc-300">
                  <ShoppingCart className="w-8 h-8 mb-1.5 text-zinc-200" />
                  <p className="text-xs text-zinc-400">Carrinho vazio — busque uma peça ou use o catálogo</p>
                </div>
              ) : (
                cart.map((item) => (
                  <div key={item.partId} className="rounded-xl border border-zinc-200/80 bg-zinc-50/60 p-2.5">
                    <div className="flex items-start gap-2">
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-zinc-900 text-sm truncate">{item.description}</p>
                        <p className="text-[11px] text-zinc-400">
                          {item.sku === 'AVULSO' ? 'Item avulso' : `SKU ${item.sku}`}
                          {item.available < 9000 ? ` · disp: ${item.available}` : ''}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 w-6 p-0 text-red-400 hover:text-red-600 shrink-0"
                        onClick={() => removeFromCart(item.partId)}
                        title="Remover item"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                    <div className="flex items-end justify-between gap-2 mt-2">
                      <div className="flex items-center gap-1">
                        <Button variant="outline" size="sm" className="h-7 w-7 p-0 bg-white" onClick={() => updateQuantity(item.partId, item.quantity - 1)}>
                          <Minus className="w-3 h-3" />
                        </Button>
                        <Input
                          type="number"
                          value={item.quantity}
                          onChange={(e) => updateQuantity(item.partId, parseFloat(e.target.value) || 0)}
                          className="w-12 h-7 text-center text-sm p-0 bg-white"
                          min={0}
                          max={item.available}
                          step="any"
                        />
                        <Button variant="outline" size="sm" className="h-7 w-7 p-0 bg-white" onClick={() => updateQuantity(item.partId, item.quantity + 1)}>
                          <Plus className="w-3 h-3" />
                        </Button>
                      </div>
                      <div className="flex items-center gap-1 text-[11px] text-zinc-400">
                        <span>R$</span>
                        <Input
                          type="number"
                          value={item.unitPrice}
                          step="0.01"
                          min={0}
                          onChange={(e) => updateUnitPrice(item.partId, parseFloat(e.target.value) || 0)}
                          className="w-[74px] h-7 text-right text-sm p-0 bg-white"
                          title="Preço unitário (editável)"
                        />
                      </div>
                      <p className="font-bold text-zinc-900 text-sm w-[84px] text-right shrink-0">{formatCurrency(item.totalPrice)}</p>
                    </div>
                  </div>
                ))
              )}
              {cart.length > 0 && (
                <Button type="button" variant="ghost" size="sm" onClick={() => setShowManualItem(true)} className="w-full text-xs text-emerald-700 hover:bg-emerald-50 gap-1">
                  <Plus className="w-3.5 h-3.5" /> Adicionar item avulso / serviço
                </Button>
              )}
            </div>

            {/* Desconto */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs text-zinc-500 flex items-center gap-1">
                  <Percent className="w-3.5 h-3.5" /> Desconto
                </Label>
                <div className="flex items-center gap-0.5 bg-zinc-100 rounded-md p-0.5">
                  <button
                    type="button"
                    onClick={() => { setDiscountType('VALUE'); setDiscount(0) }}
                    className={`px-2 py-0.5 rounded text-xs font-medium transition-colors ${discountType === 'VALUE' ? 'bg-white text-emerald-700 shadow-sm' : 'text-zinc-500 hover:text-zinc-700'}`}
                  >R$</button>
                  <button
                    type="button"
                    onClick={() => { setDiscountType('PERCENT'); setDiscount(0) }}
                    className={`px-2 py-0.5 rounded text-xs font-medium transition-colors ${discountType === 'PERCENT' ? 'bg-white text-emerald-700 shadow-sm' : 'text-zinc-500 hover:text-zinc-700'}`}
                  >%</button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[5, 10, 15].map((p) => (
                  <button
                    key={`pct-${p}`}
                    type="button"
                    onClick={() => { setDiscountType('PERCENT'); setDiscount(p) }}
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors ${discountType === 'PERCENT' && discount === p ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-zinc-600 border-zinc-200 hover:border-emerald-300'}`}
                  >{p}%</button>
                ))}
                {[10, 20, 50].map((v) => (
                  <button
                    key={`val-${v}`}
                    type="button"
                    onClick={() => { setDiscountType('VALUE'); setDiscount(v) }}
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors ${discountType === 'VALUE' && discount === v ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-zinc-600 border-zinc-200 hover:border-emerald-300'}`}
                  >-R$ {v}</button>
                ))}
              </div>
              <Input
                type="number"
                value={discount || ''}
                onChange={(e) => setDiscount(Math.max(0, parseFloat(e.target.value) || 0))}
                placeholder={discountType === 'VALUE' ? 'Valor em R$' : 'Percentual'}
                min={0}
                max={discountType === 'PERCENT' ? 100 : subtotal}
                step={discountType === 'PERCENT' ? 1 : 0.01}
                className="h-9 text-sm"
              />
              {discountValue > 0 && (
                <p className="text-xs text-zinc-400">
                  Desconto de {formatCurrency(discountValue)}{discountType === 'PERCENT' ? ` (${discount}%)` : ''}
                </p>
              )}
            </div>

            {/* Observação */}
            <div className="space-y-1">
              <Label className="text-xs text-zinc-500">Observação</Label>
              <Input
                value={obs}
                onChange={(e) => setObs(e.target.value)}
                placeholder="Observação da venda..."
                className="h-9 text-sm"
              />
            </div>
          </div>

          {/* Totais + Pagamento */}
          <div className="border-t border-zinc-200 bg-zinc-50/60 p-4 space-y-3 shrink-0">
            <div className="space-y-1">
              <div className="flex justify-between text-sm">
                <span className="text-zinc-500">Subtotal</span>
                <span className="font-medium text-zinc-900">{formatCurrency(subtotal)}</span>
              </div>
              {discountValue > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-zinc-500">Desconto</span>
                  <span className="text-red-600 font-medium">-{formatCurrency(discountValue)}</span>
                </div>
              )}
              <div className="flex justify-between items-baseline pt-1">
                <span className="text-base font-bold text-zinc-900">Total</span>
                <span className="text-3xl font-extrabold text-emerald-700 tabular-nums">{formatCurrency(totalAmount)}</span>
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs text-zinc-500 flex items-center gap-1">
                <Wallet className="w-3.5 h-3.5" /> Forma de pagamento
              </Label>
              <div className="grid grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={() => setPaymentMethod('DINHEIRO')}
                  className={`flex flex-col items-center gap-1 p-2.5 rounded-xl border-2 transition-all ${paymentMethod === 'DINHEIRO' ? 'border-emerald-500 bg-emerald-50 text-emerald-700' : 'border-zinc-200 bg-white hover:border-zinc-300 text-zinc-600'}`}
                >
                  <Banknote className="w-5 h-5" /><span className="text-[11px] font-medium">Dinheiro</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('PIX')}
                  className={`flex flex-col items-center gap-1 p-2.5 rounded-xl border-2 transition-all ${paymentMethod === 'PIX' ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-zinc-200 bg-white hover:border-zinc-300 text-zinc-600'}`}
                >
                  <QrCode className="w-5 h-5" /><span className="text-[11px] font-medium">PIX</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('CARTAO')}
                  className={`flex flex-col items-center gap-1 p-2.5 rounded-xl border-2 transition-all ${paymentMethod === 'CARTAO' ? 'border-purple-500 bg-purple-50 text-purple-700' : 'border-zinc-200 bg-white hover:border-zinc-300 text-zinc-600'}`}
                >
                  <CreditCard className="w-5 h-5" /><span className="text-[11px] font-medium">Cartão</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('')}
                  className={`flex flex-col items-center gap-1 p-2.5 rounded-xl border-2 transition-all ${paymentMethod === '' ? 'border-zinc-800 bg-zinc-100 text-zinc-900' : 'border-zinc-200 bg-white hover:border-zinc-300 text-zinc-600'}`}
                  title="Lançar a prazo (fiado) — fica em aberto no histórico"
                >
                  <Clock className="w-5 h-5" /><span className="text-[11px] font-medium">A prazo</span>
                </button>
              </div>
            </div>

            {paymentMethod === 'CARTAO' && (
              <div className="space-y-1.5 rounded-xl border border-purple-100 bg-white p-3">
                <Label className="text-xs text-zinc-500 flex items-center gap-1">
                  <CreditCard className="w-3.5 h-3.5" /> Parcelas no cartão
                </Label>
                <select
                  value={cardInstallments}
                  onChange={(e) => setCardInstallments(parseInt(e.target.value) || 1)}
                  className="w-full h-9 rounded-lg bg-white border border-zinc-200 px-2 text-sm font-medium outline-none focus:border-purple-400"
                >
                  {Array.from({ length: 12 }, (_, idx) => idx + 1).map((n) => {
                    const parcelas = calcularParcelas(totalAmount, n)
                    return (
                      <option key={n} value={n}>
                        {n === 1 ? `1x à vista · ${formatCurrency(totalAmount)}` : `${n}x de ${formatCurrency(parcelas[0])}`}
                      </option>
                    )
                  })}
                </select>
                <p className="text-[11px] text-zinc-400">A 1ª parcela é paga hoje; as demais viram contas a receber no Financeiro.</p>
              </div>
            )}

            {paymentMethod === 'PIX' && (
              <button
                type="button"
                onClick={() => void handleGeneratePix()}
                disabled={processing || cart.length === 0}
                className="w-full flex items-center justify-center gap-2 h-10 rounded-xl border-2 border-blue-500 bg-blue-50 text-blue-700 font-bold text-sm hover:bg-blue-100 disabled:opacity-50 transition-colors"
              >
                <QrCode className="w-5 h-5" /> Gerar PIX com QR (Mercado Pago)
              </button>
            )}

            {paymentMethod === 'DINHEIRO' && (
              <div className="space-y-1.5 rounded-xl border border-emerald-100 bg-white p-3">
                <Label className="text-xs text-zinc-500 flex items-center gap-1">
                  <CircleDollarSign className="w-3.5 h-3.5" /> Dinheiro recebido (troco)
                </Label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-zinc-400 font-bold">R$</span>
                    <Input
                      type="number"
                      step="0.01"
                      min={0}
                      value={amountReceived}
                      onChange={(e) => setAmountReceived(e.target.value)}
                      placeholder={totalAmount.toFixed(2)}
                      className="pl-8 h-9 font-semibold"
                    />
                  </div>
                  <div className="flex gap-1">
                    {[50, 100, 200].map((v) => (
                      <button key={v} type="button" onClick={() => setAmountReceived(String(v))} className="px-2 py-1.5 rounded-lg bg-zinc-100 hover:bg-emerald-100 text-xs font-semibold text-zinc-700 transition-colors">R$ {v}</button>
                    ))}
                  </div>
                </div>
                {receivedValue > 0 && trocoInfo.falta > 0 && (
                  <p className="text-xs font-semibold text-red-600">Falta {formatCurrency(trocoInfo.falta)} para completar o total</p>
                )}
                {trocoInfo.troco > 0 && (
                  <p className="text-sm font-bold text-emerald-700">Troco: {formatCurrency(trocoInfo.troco)}</p>
                )}
                {receivedValue >= totalAmount && totalAmount > 0 && trocoInfo.troco === 0 && (
                  <p className="text-xs text-zinc-400">Sem troco</p>
                )}
              </div>
            )}

            <Button
              onClick={handleFinalizeSale}
              disabled={cart.length === 0 || processing}
              className="w-full h-13 py-3.5 text-base font-bold bg-emerald-600 hover:bg-emerald-700 text-white gap-2 shadow-sm"
            >
              {processing ? <Loader2 className="w-5 h-5 animate-spin" /> : <Check className="w-5 h-5" />}
              {processing ? 'Finalizando...' : paymentMethod ? `Finalizar · ${formatCurrency(totalAmount)}` : `Lançar a prazo · ${formatCurrency(totalAmount)}`}
            </Button>
            <p className="text-[11px] text-zinc-400 text-center hidden lg:block">F9 finaliza · F2 busca peças · ↑↓↵ navega e adiciona</p>
          </div>
        </div>
      </div>

      {/* ============================================= */}
      {/* CLIENT PICKER DIALOG */}
      {/* ============================================= */}
      <Dialog open={showClientPicker} onOpenChange={setShowClientPicker}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-zinc-900">Selecionar Cliente</DialogTitle>
          </DialogHeader>

          <div className="space-y-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                placeholder="Buscar por nome ou CPF..."
                value={clientSearch}
                onChange={(e) => {
                  setClientSearch(e.target.value)
                  fetchClients(e.target.value)
                }}
                className="pl-9"
              />
            </div>

            <div className="max-h-64 overflow-y-auto space-y-1">
              {clients.length === 0 ? (
                <p className="text-center py-8 text-sm text-zinc-400">
                  {clientSearch ? 'Nenhum cliente encontrado' : 'Digite para buscar clientes'}
                </p>
              ) : (
                clients.map((client) => (
                  <button
                    key={client.id}
                    onClick={() => selectClient(client)}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-emerald-50 text-left transition-colors"
                  >
                    <div className="w-8 h-8 rounded-full bg-zinc-100 flex items-center justify-center shrink-0">
                      <User className="w-4 h-4 text-zinc-500" />
                    </div>
                    <div>
                      <p className="font-medium text-zinc-900 text-sm">{client.name}</p>
                      {client.cpfCnpj && (
                        <p className="text-xs text-zinc-500">{formatCPFCNPJ(client.cpfCnpj)}</p>
                      )}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowClientPicker(false)}>
              Cancelar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ============================================= */}
      {/* OPEN CASH REGISTER DIALOG */}
      {/* ============================================= */}
      <Dialog open={showOpenCashModal} onOpenChange={setShowOpenCashModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-emerald-900">
              <Banknote className="w-5 h-5 text-emerald-600" />
              Abertura de Caixa PDV
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="p-3 bg-emerald-50 rounded-lg border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
              <User className="w-4 h-4 shrink-0 text-emerald-600" />
              <span>Operador: <strong>{user?.name || 'Vendedor'}</strong></span>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Saldo Inicial (Troco em Dinheiro) *</Label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-zinc-500 font-bold">R$</span>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  value={initialBalanceInput}
                  onChange={(e) => setInitialBalanceInput(e.target.value)}
                  className="pl-9 font-bold text-lg"
                  autoFocus
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Observações (Opcional)</Label>
              <Input
                placeholder="Ex: Notas miúdas de troco..."
                value={cashObsInput}
                onChange={(e) => setCashObsInput(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setShowOpenCashModal(false)}>
              Cancelar
            </Button>
            <Button
              onClick={handleOpenCashRegister}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-1"
            >
              <Check className="w-4 h-4" /> Abrir Caixa
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ============================================= */}
      {/* CLOSE CASH REGISTER DIALOG */}
      {/* ============================================= */}
      <Dialog open={showCloseCashModal} onOpenChange={setShowCloseCashModal}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-zinc-900">
              <Receipt className="w-5 h-5 text-red-600" />
              Fechamento de Caixa - Turno
            </DialogTitle>
          </DialogHeader>

          {cashRegister.session ? (
            <div className="space-y-4 py-2">
              <div className="p-3 bg-zinc-50 rounded-lg border border-zinc-200 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-zinc-500">Saldo Inicial (Troco):</span>
                  <span className="font-semibold">{formatCurrency(cashRegister.session.initialBalance)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">(+) Vendas em Dinheiro:</span>
                  <span className="font-semibold text-emerald-700">{formatCurrency(cashRegister.session.totalCashSales)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">(+) Suprimentos de Troco:</span>
                  <span className="font-semibold text-blue-700">{formatCurrency(cashRegister.session.totalSuprimentos)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">(-) Sangrias (Retiradas):</span>
                  <span className="font-semibold text-red-600">-{formatCurrency(cashRegister.session.totalSangrias)}</span>
                </div>
                <Separator />
                <div className="flex justify-between text-sm font-bold pt-1">
                  <span>Saldo Esperado na Gaveta (Dinheiro):</span>
                  <span className="text-emerald-800">{formatCurrency(cashRegister.session.expectedCashInHand)}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs bg-zinc-100/70 p-2.5 rounded-lg border">
                <div>
                  <span className="text-zinc-500 block">Vendas PIX:</span>
                  <span className="font-bold text-blue-700 text-sm">{formatCurrency(cashRegister.session.totalPixSales)}</span>
                </div>
                <div>
                  <span className="text-zinc-500 block">Vendas Cartão:</span>
                  <span className="font-bold text-purple-700 text-sm">{formatCurrency(cashRegister.session.totalCardSales)}</span>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Valor em Dinheiro Contado na Gaveta (R$) *</Label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-zinc-500 font-bold">R$</span>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    value={countedCashInput}
                    onChange={(e) => setCountedCashInput(e.target.value)}
                    className="pl-9 font-bold text-lg"
                    autoFocus
                  />
                </div>
                {(() => {
                  const diff = (parseFloat(countedCashInput) || 0) - Number(cashRegister.session.expectedCashInHand)
                  if (isNaN(diff)) return null
                  return (
                    <div className={`text-xs font-medium mt-1 ${diff === 0 ? 'text-emerald-600' : diff > 0 ? 'text-blue-600' : 'text-red-600'}`}>
                      Divergência / Sobra: {formatCurrency(diff)} {diff === 0 ? '(Bateu exato!)' : diff > 0 ? '(Sobra)' : '(Falta)'}
                    </div>
                  )
                })()}
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Observações de Fechamento</Label>
                <Input
                  placeholder="Justificativa de divergência ou repasse..."
                  value={cashObsInput}
                  onChange={(e) => setCashObsInput(e.target.value)}
                />
              </div>
            </div>
          ) : (
            <p className="text-sm text-zinc-500 py-4">Nenhum caixa aberto para este operador.</p>
          )}

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setShowCloseCashModal(false)}>
              Cancelar
            </Button>
            <Button
              onClick={handleCloseCashRegister}
              className="bg-red-600 hover:bg-red-700 text-white font-semibold gap-1"
            >
              <Check className="w-4 h-4" /> Confirmar Fechamento
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ============================================= */}
      {/* SANGRIA / SUPRIMENTO MOVEMENT DIALOG */}
      {/* ============================================= */}
      <Dialog open={showMovementModal} onOpenChange={setShowMovementModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-zinc-900">
              <Banknote className="w-5 h-5 text-amber-600" />
              Movimentação de Caixa (Sangria / Aporte)
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Tipo de Movimentação *</Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setMovementType('SANGRIA')}
                  className={`p-3 rounded-lg border-2 text-xs font-bold transition-all ${
                    movementType === 'SANGRIA'
                      ? 'border-red-500 bg-red-50 text-red-700'
                      : 'border-zinc-200 text-zinc-600'
                  }`}
                >
                  SANGRIA (Retirada)
                </button>
                <button
                  type="button"
                  onClick={() => setMovementType('SUPRIMENTO')}
                  className={`p-3 rounded-lg border-2 text-xs font-bold transition-all ${
                    movementType === 'SUPRIMENTO'
                      ? 'border-blue-500 bg-blue-50 text-blue-700'
                      : 'border-zinc-200 text-zinc-600'
                  }`}
                >
                  SUPRIMENTO (Aporte)
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Valor (R$) *</Label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-zinc-500 font-bold">R$</span>
                <Input
                  type="number"
                  step="0.01"
                  min="0.01"
                  placeholder="0.00"
                  value={movementAmountInput}
                  onChange={(e) => setMovementAmountInput(e.target.value)}
                  className="pl-9 font-bold text-lg"
                  autoFocus
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Motivo / Descrição</Label>
              <Input
                placeholder={movementType === 'SANGRIA' ? 'Ex: Sangria periódica para cofre...' : 'Ex: Reforço de troco...'}
                value={movementDescInput}
                onChange={(e) => setMovementDescInput(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setShowMovementModal(false)}>
              Cancelar
            </Button>
            <Button
              onClick={handleCreateMovement}
              disabled={!movementAmountInput || parseFloat(movementAmountInput) <= 0}
              className="bg-amber-600 hover:bg-amber-700 text-white font-semibold gap-1"
            >
              <Check className="w-4 h-4" /> Registrar Movimentação
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* ============================================= */}
      {/* ITEM AVULSO */}
      {/* ============================================= */}
      <Dialog open={showManualItem} onOpenChange={setShowManualItem}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-zinc-900 flex items-center gap-2">
              <Plus className="w-5 h-5 text-emerald-600" /> Item avulso
            </DialogTitle>
            <p className="text-xs text-zinc-500">Serviço ou produto vendido sem cadastro no estoque (não dá baixa).</p>
          </DialogHeader>

          <div className="space-y-3 py-1">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Descrição *</Label>
              <Input
                value={manualDesc}
                onChange={(e) => setManualDesc(e.target.value)}
                placeholder="Ex: Mão de obra freios, lavagem, taxa de entrega..."
                autoFocus
                onKeyDown={(e) => { if (e.key === 'Enter') addManualItem() }}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Quantidade *</Label>
                <Input
                  type="number"
                  step="any"
                  min="0"
                  value={manualQty}
                  onChange={(e) => setManualQty(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') addManualItem() }}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Valor unitário (R$)</Label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-zinc-500 font-bold">R$</span>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    value={manualPrice}
                    onChange={(e) => setManualPrice(e.target.value)}
                    placeholder="0,00"
                    className="pl-9"
                    onKeyDown={(e) => { if (e.key === 'Enter') addManualItem() }}
                  />
                </div>
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setShowManualItem(false)}>Cancelar</Button>
            <Button onClick={addManualItem} disabled={!manualDesc.trim()} className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1">
              <Plus className="w-4 h-4" /> Adicionar à venda
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ============================================= */}
      {/* ATALHOS */}
      {/* ============================================= */}
      <Dialog open={showShortcuts} onOpenChange={setShowShortcuts}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-zinc-900 flex items-center gap-2">
              <Keyboard className="w-5 h-5 text-emerald-600" /> Atalhos do PDV
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-2.5 py-1 text-sm">
            {[
              ['F2 ou Ctrl+K', 'Ir para a busca de peças'],
              ['↑ ↓', 'Navegar pelos resultados'],
              ['Enter', 'Adicionar peça selecionada (ou bipar o código)'],
              ['Esc', 'Limpar a busca'],
              ['F9', 'Finalizar a venda'],
              ['Câmera', 'Ler código de barras com a webcam (botão ao lado da busca)'],
            ].map(([tecla, acao]) => (
              <div key={tecla} className="flex items-center justify-between gap-3">
                <span className="text-zinc-600">{acao}</span>
                <kbd className="px-2 py-1 text-xs font-bold text-zinc-700 bg-zinc-100 border border-zinc-300 rounded-md shrink-0">{tecla}</kbd>
              </div>
            ))}
            <p className="text-xs text-zinc-400 pt-1">Leitor de código de barras funciona como teclado: bipou o SKU e pausou — o item entra sozinho.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowShortcuts(false)}>Fechar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ============================================= */}
      {/* SUCESSO PÓS-VENDA (recibo + troco) */}
      {/* ============================================= */}
      <Dialog open={showSuccess} onOpenChange={setShowSuccess}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="sr-only">Venda finalizada</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col items-center text-center pt-1">
            <CheckCircle2 className="w-12 h-12 text-emerald-500" />
            <p className="text-lg font-bold text-zinc-900 mt-1">Venda {lastSale?.number || ''} finalizada!</p>
            {lastSale?.paymentMethod === 'DINHEIRO' && lastReceived > 0 && (
              <div className="w-full mt-3 rounded-xl bg-emerald-50 border border-emerald-200 p-3 space-y-1">
                <div className="flex justify-between text-sm">
                  <span className="text-zinc-500">Cliente entregou</span>
                  <span className="font-semibold">{formatCurrency(lastReceived)}</span>
                </div>
                <div className="flex justify-between text-base font-bold text-emerald-800">
                  <span>Troco para devolver</span>
                  <span>{formatCurrency(lastChange)}</span>
                </div>
              </div>
            )}
            {lastInstallments > 1 && (
              <p className="w-full mt-3 rounded-xl bg-blue-50 border border-blue-200 p-3 text-sm text-blue-800 font-medium">
                Cartão em {lastInstallments}x — parcelas lançadas no Financeiro (a 1ª paga hoje).
              </p>
            )}
            {lastSale && !lastSale.paymentMethod && (
              <p className="w-full mt-3 rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-800 font-medium">
                Venda lançada a prazo — ficou em aberto no histórico para receber depois.
              </p>
            )}
          </div>

          {lastSale && authOffice && (
            <PdvReceipt
              sale={lastSale}
              office={{
                name: authOffice.name || 'KiteOS',
                cnpj: authOffice.cnpj || '',
                email: authOffice.email || '',
                phone: authOffice.phone,
                address: authOffice.address,
                city: authOffice.city,
                state: authOffice.state,
                logo: authOffice.logo,
              }}
              onClose={() => setShowSuccess(false)}
            />
          )}

          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => lastSale && handleEmitNF(lastSale)}
              disabled={generatingNF || !lastSale}
              className="gap-1 border-amber-200 text-amber-700 hover:bg-amber-50"
            >
              {generatingNF ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />} Emitir NF-e
            </Button>
            <Button
              onClick={() => { setShowSuccess(false); setTimeout(() => searchInputRef.current?.focus(), 100) }}
              className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
            >
              <ShoppingCart className="w-4 h-4" /> Nova venda
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ============================================= */}
      {/* VENDA EM ESPERA */}
      {/* ============================================= */}
      <Dialog open={showHeld} onOpenChange={setShowHeld}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-zinc-900 flex items-center gap-2">
              <Pause className="w-5 h-5 text-amber-600" /> Vendas em espera
            </DialogTitle>
            <p className="text-xs text-zinc-500">Segure uma venda para atender outro cliente e recupere quando voltar. Ficam salvas neste navegador.</p>
          </DialogHeader>

          <div className="max-h-80 overflow-y-auto space-y-2 py-1">
            {heldSales.length === 0 ? (
              <p className="text-center py-8 text-sm text-zinc-400">Nenhuma venda em espera.</p>
            ) : (
              heldSales.map((held) => {
                const subHeld = held.items.reduce((acc, it) => acc + it.totalPrice, 0)
                const totalHeld = Math.max(0, subHeld - calcularDescontoPDV(subHeld, held.discount, held.discountType))
                return (
                  <div key={held.id} className="flex items-center gap-3 rounded-xl border border-zinc-200 bg-white p-3">
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-zinc-900 text-sm truncate">{held.label}</p>
                      <p className="text-xs text-zinc-400">
                        {new Date(held.at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · {held.items.length} {held.items.length === 1 ? 'item' : 'itens'} · <span className="font-semibold text-emerald-700">{formatCurrency(totalHeld)}</span>
                      </p>
                    </div>
                    <Button type="button" size="sm" onClick={() => loadHeldSale(held)} className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1 shrink-0">
                      <Play className="w-3.5 h-3.5" /> Recuperar
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => deleteHeldSale(held.id)} className="h-8 w-8 p-0 text-red-400 hover:text-red-600 shrink-0" title="Excluir venda em espera">
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                )
              })
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowHeld(false)}>Fechar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ============================================= */}
      {/* LEITOR DE CÓDIGO DE BARRAS (CÂMERA) */}
      {/* ============================================= */}
      <Dialog open={showScanner} onOpenChange={setShowScanner}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-zinc-900 flex items-center gap-2">
              <Camera className="w-5 h-5 text-emerald-600" /> Ler código de barras
            </DialogTitle>
          </DialogHeader>
          {scannerError ? (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-sm text-amber-800">{scannerError}</div>
          ) : (
            <video ref={videoRef} autoPlay playsInline muted className="w-full rounded-xl bg-black aspect-[4/3] object-cover" />
          )}
          <p className="text-xs text-zinc-500 text-center">Aponte a câmera para o código de barras da peça ou da etiqueta. Assim que ler, o item entra no carrinho.</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowScanner(false)}>Cancelar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ============================================= */}
      {/* PIX MERCADO PAGO (QR + COPIA E COLA) */}
      {/* ============================================= */}
      <Dialog open={showPix} onOpenChange={setShowPix}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-zinc-900 flex items-center gap-2">
              <QrCode className="w-5 h-5 text-blue-600" /> Receber via PIX
            </DialogTitle>
          </DialogHeader>
          {pixData && (
            <div className="space-y-3 py-1">
              <div className="text-center">
                <p className="text-xs text-zinc-500">Venda {pixData.number} · Mercado Pago da oficina</p>
                <p className="text-3xl font-extrabold text-zinc-900">{formatCurrency(pixData.amount)}</p>
              </div>
              {pixData.qrCodeBase64 ? (
                <img
                  src={`data:image/png;base64,${pixData.qrCodeBase64}`}
                  alt="QR Code PIX"
                  className="w-56 h-56 mx-auto rounded-xl border border-zinc-200 bg-white"
                />
              ) : (
                <p className="text-sm text-zinc-500 text-center">QR Code indisponível — use o copia e cola abaixo.</p>
              )}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-zinc-600">PIX copia e cola</Label>
                <div className="flex gap-2">
                  <Input readOnly value={pixData.qrCode} className="font-mono text-[11px]" />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="shrink-0 gap-1"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(pixData.qrCode)
                        toast.success('Código PIX copiado')
                      } catch {
                        toast.error('Não foi possível copiar automaticamente — selecione o código e copie')
                      }
                    }}
                  >
                    <Copy className="w-3.5 h-3.5" /> Copiar
                  </Button>
                </div>
              </div>
              <p className="flex items-center justify-center gap-2 text-sm text-zinc-500">
                <Loader2 className="w-4 h-4 animate-spin text-blue-600" /> Aguardando o pagamento do cliente...
              </p>
              <p className="text-[11px] text-zinc-400 text-center">Se fechar esta tela, a venda {pixData.number} fica em aberto no histórico.</p>
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setShowPix(false)}>Fechar</Button>
            <Button onClick={() => void checkPixStatus()} disabled={pixChecking} className="bg-blue-600 hover:bg-blue-700 text-white gap-1">
              {pixChecking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Já paguei — verificar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ============================================= */}
      {/* IMPORTAR ITENS DA OS */}
      {/* ============================================= */}
      <Dialog open={showOsPicker} onOpenChange={setShowOsPicker}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-zinc-900 flex items-center gap-2">
              <ClipboardList className="w-5 h-5 text-blue-600" /> Importar itens da OS
            </DialogTitle>
            <p className="text-xs text-zinc-500">Os itens e serviços da ordem entram na venda (peças com baixa de estoque).</p>
          </DialogHeader>

          <div className="space-y-3 py-1">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <Input
                placeholder="Buscar por nº da OS, cliente, placa ou modelo..."
                value={osSearch}
                onChange={(e) => { setOsSearch(e.target.value); fetchOsList(e.target.value) }}
                className="pl-9"
                autoFocus
              />
            </div>
            <div className="max-h-72 overflow-y-auto space-y-1.5">
              {osLoading ? (
                <div className="flex items-center justify-center py-10">
                  <Loader2 className="w-5 h-5 animate-spin text-emerald-600" />
                  <span className="ml-2 text-sm text-zinc-500">Buscando ordens de serviço...</span>
                </div>
              ) : osList.length === 0 ? (
                <p className="text-center py-10 text-sm text-zinc-400">Nenhuma OS encontrada.</p>
              ) : (
                osList.map((os) => (
                  <button
                    key={os.id}
                    type="button"
                    onClick={() => void importFromOs(os)}
                    className="w-full flex items-center gap-3 rounded-xl border border-zinc-200 bg-white px-3 py-2.5 text-left hover:border-blue-300 hover:bg-blue-50/50 transition-colors"
                  >
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-zinc-900 text-sm">OS {os.number} <span className="font-normal text-zinc-500">· {os.clientName}</span></p>
                      <p className="text-xs text-zinc-400 truncate">{os.vehicle || '—'}{os.status ? ` · ${os.status}` : ''}</p>
                    </div>
                    <span className="font-bold text-emerald-700 text-sm shrink-0">{os.total > 0 ? formatCurrency(os.total) : '—'}</span>
                  </button>
                ))
              )}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowOsPicker(false)}>Fechar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Client Invoice Modal (também na tela principal) */}
      <Dialog open={showClientInvoice} onOpenChange={setShowClientInvoice}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Nota Fiscal de Venda</DialogTitle>
          </DialogHeader>
          {clientInvoiceData && (
            <ClientInvoiceDoc
              invoice={clientInvoiceData}
              onClose={() => setShowClientInvoice(false)}
            />
          )}
        </DialogContent>
      </Dialog>

    </div>
  )
}
