/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { 
  Plus, 
  Minus, 
  Trash2, 
  Send, 
  LayoutDashboard, 
  ReceiptText, 
  Settings, 
  X, 
  CheckCircle2, 
  ChevronRight,
  Package,
  ShoppingCart,
  History,
  TrendingUp,
  User,
  LogOut,
  LogIn,
  AlertCircle
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { toast, Toaster } from 'sonner';
import { 
  auth, 
  db, 
  loginWithGoogle, 
  logout, 
  collection, 
  doc, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  onSnapshot, 
  query, 
  orderBy, 
  Timestamp,
  handleFirestoreError,
  OperationType,
  FirebaseUser
} from './firebase';

// --- Types ---

interface Product {
  id: string;
  name: string;
  price: number;
  category: 'T-shirt' | 'Poster' | 'Magazine';
}

interface CartItem {
  productId: string;
  quantity: number;
}

interface OrderItem {
  name: string;
  quantity: number;
  price: number;
}

type OrderStatus = 'Pending' | 'Shipped' | 'Delivered' | 'Cancelled';

interface Order {
  id: string;
  date: string;
  customerName: string;
  phoneNumber: string;
  items: OrderItem[];
  total: number;
  notes?: string;
  status: OrderStatus;
}

// --- Default Data ---

const DEFAULT_PRODUCTS: Product[] = [
  { id: '1', name: 'Oversized Spider-Man Tee', price: 599, category: 'T-shirt' },
  { id: '2', name: 'Vintage Movie Poster', price: 200, category: 'Poster' },
  { id: '3', name: 'Artie Printz Magazine Vol. 1', price: 350, category: 'Magazine' },
];

export default function App() {
  // --- State ---
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [view, setView] = useState<'billing' | 'dashboard' | 'admin'>('billing');
  const [products, setProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  
  // Form State
  const [customerName, setCustomerName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  
  // Admin State
  const [isAddingProduct, setIsAddingProduct] = useState(false);
  const [newProduct, setNewProduct] = useState<Partial<Product>>({ category: 'T-shirt' });
  const [confirmModal, setConfirmModal] = useState<{
    show: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
  }>({ show: false, title: '', message: '', onConfirm: () => {} });

  // --- Auth & Sync ---
  useEffect(() => {
    const unsubscribe = auth.onAuthStateChanged((user) => {
      setUser(user);
      setIsAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!user) {
      setProducts([]);
      setOrders([]);
      return;
    }

    // Sync Products
    const productsUnsubscribe = onSnapshot(
      query(collection(db, 'products'), orderBy('name')),
      (snapshot) => {
        const productsList = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        })) as Product[];
        setProducts(productsList);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'products')
    );

    // Sync Orders
    const ordersUnsubscribe = onSnapshot(
      query(collection(db, 'orders'), orderBy('date', 'desc')),
      (snapshot) => {
        const ordersList = snapshot.docs.map(doc => {
          const data = doc.data();
          return {
            id: doc.id,
            ...data,
            date: data.date instanceof Timestamp ? data.date.toDate().toISOString() : data.date
          };
        }) as Order[];
        setOrders(ordersList);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'orders')
    );

    return () => {
      productsUnsubscribe();
      ordersUnsubscribe();
    };
  }, [user]);

  // --- Calculations ---
  const cartTotal = useMemo(() => {
    return cart.reduce((total, item) => {
      const product = products.find(p => p.id === item.productId);
      return total + (product ? product.price * item.quantity : 0);
    }, 0);
  }, [cart, products]);

  const todaySales = useMemo(() => {
    const today = new Date().toLocaleDateString();
    return orders
      .filter(order => new Date(order.date).toLocaleDateString() === today)
      .reduce((sum, order) => sum + order.total, 0);
  }, [orders]);

  const todayOrdersCount = useMemo(() => {
    const today = new Date().toLocaleDateString();
    return orders.filter(order => new Date(order.date).toLocaleDateString() === today).length;
  }, [orders]);

  // --- Handlers ---
  const addToCart = (productId: string) => {
    setCart(prev => {
      const existing = prev.find(item => item.productId === productId);
      if (existing) {
        return prev.map(item => 
          item.productId === productId ? { ...item, quantity: item.quantity + 1 } : item
        );
      }
      return [...prev, { productId, quantity: 1 }];
    });
  };

  const updateQuantity = (productId: string, delta: number) => {
    setCart(prev => {
      return prev.map(item => {
        if (item.productId === productId) {
          const newQty = Math.max(1, item.quantity + delta);
          return { ...item, quantity: newQty };
        }
        return item;
      });
    });
  };

  const removeFromCart = (productId: string) => {
    setCart(prev => prev.filter(item => item.productId !== productId));
  };

  const clearCart = () => {
    setCart([]);
    setCustomerName('');
    setPhoneNumber('');
    setOrderNotes('');
  };

  const handlePlaceOrder = async (shouldOpenWhatsApp: boolean = false) => {
    if (!customerName || !phoneNumber) {
      alert('Please enter customer name and phone number.');
      return;
    }

    if (cart.length === 0) {
      alert('Cart is empty.');
      return;
    }

    try {
      const orderItems: OrderItem[] = [];
      let itemsText = '';
      
      cart.forEach(item => {
        const product = products.find(p => p.id === item.productId);
        if (product) {
          itemsText += `- ${product.name} x${item.quantity} – ₹${product.price * item.quantity}\n`;
          orderItems.push({
            name: product.name,
            quantity: item.quantity,
            price: product.price
          });
        }
      });

      // Clean phone number
      let cleanPhone = phoneNumber.replace(/\D/g, '');
      if (cleanPhone.length === 10) cleanPhone = '91' + cleanPhone;

      // Save Order to Firestore
      await addDoc(collection(db, 'orders'), {
        date: Timestamp.now(),
        customerName,
        phoneNumber: cleanPhone,
        items: orderItems,
        total: cartTotal,
        notes: orderNotes,
        status: 'Pending'
      });

      if (shouldOpenWhatsApp) {
        const message = `Hi 👋\nYour order from *ARTIE PRINTZ*:\n\n🧾 Items:\n${itemsText}${orderNotes ? `\n📝 Note: ${orderNotes}\n` : ''}\n*Total: ₹${cartTotal}*\n\nThank you ❤️`;
        const encodedMessage = encodeURIComponent(message);
        window.open(`https://wa.me/${cleanPhone}?text=${encodedMessage}`, '_blank');
        toast.success('Order placed & WhatsApp opened!');
      } else {
        toast.success('Order placed successfully!');
      }

      // Reset
      clearCart();
    } catch (error) {
      toast.error('Failed to place order');
      handleFirestoreError(error, OperationType.WRITE, 'orders');
    }
  };

  const deleteOrder = async (orderId: string) => {
    setConfirmModal({
      show: true,
      title: 'Delete Order',
      message: 'Are you sure you want to delete this order? This action cannot be undone.',
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, 'orders', orderId));
          toast.success('Order deleted');
        } catch (error) {
          toast.error('Failed to delete order');
          handleFirestoreError(error, OperationType.DELETE, `orders/${orderId}`);
        }
        setConfirmModal(prev => ({ ...prev, show: false }));
      }
    });
  };

  const updateOrderStatus = async (orderId: string, newStatus: OrderStatus) => {
    try {
      await updateDoc(doc(db, 'orders', orderId), { status: newStatus });
      toast.success(`Order status updated to ${newStatus}`);
    } catch (error) {
      toast.error('Failed to update status');
      handleFirestoreError(error, OperationType.UPDATE, `orders/${orderId}`);
    }
  };

  const addProduct = async () => {
    if (!newProduct.name || !newProduct.price) return;
    try {
      await addDoc(collection(db, 'products'), {
        name: newProduct.name,
        price: Number(newProduct.price),
        category: newProduct.category as any
      });
      toast.success('Product added to inventory');
      setNewProduct({ category: 'T-shirt' });
      setIsAddingProduct(false);
    } catch (error) {
      toast.error('Failed to add product');
      handleFirestoreError(error, OperationType.WRITE, 'products');
    }
  };

  const deleteProduct = async (id: string) => {
    setConfirmModal({
      show: true,
      title: 'Delete Product',
      message: 'Are you sure you want to delete this product from inventory?',
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, 'products', id));
          toast.success('Product deleted');
        } catch (error) {
          toast.error('Failed to delete product');
          handleFirestoreError(error, OperationType.DELETE, `products/${id}`);
        }
        setConfirmModal(prev => ({ ...prev, show: false }));
      }
    });
  };

  // --- Components ---

  const NavItem = ({ id, icon: Icon, label }: { id: typeof view, icon: any, label: string }) => (
    <button
      onClick={() => setView(id)}
      className={`flex items-center gap-2 px-4 py-2 rounded-full transition-all ${
        view === id 
          ? 'bg-black text-white shadow-lg' 
          : 'text-gray-500 hover:bg-gray-100'
      }`}
    >
      <Icon size={18} />
      <span className="font-medium text-sm">{label}</span>
    </button>
  );

  if (!isAuthReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white">
        <div className="w-12 h-12 border-4 border-black border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center p-6">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-md bg-white border border-gray-100 p-12 rounded-[3rem] shadow-2xl text-center"
        >
          <div className="w-20 h-20 bg-black rounded-3xl flex items-center justify-center text-white font-bold text-4xl mx-auto mb-8">A</div>
          <h1 className="text-3xl font-black uppercase tracking-tighter mb-2">Artie Printz</h1>
          <p className="text-gray-400 text-sm mb-12">Private Billing & Inventory System</p>
          
          <button
            onClick={loginWithGoogle}
            className="w-full bg-brand-yellow text-black font-black py-4 rounded-2xl flex items-center justify-center gap-3 hover:shadow-xl transition-all uppercase tracking-widest text-sm"
          >
            <LogIn size={20} />
            Login with Google
          </button>
          
          <div className="mt-8 flex items-center gap-2 justify-center text-[10px] text-gray-300 font-bold uppercase tracking-widest">
            <AlertCircle size={12} />
            Authorized Access Only
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white text-black selection:bg-brand-yellow selection:text-black">
      <Toaster position="top-center" richColors />
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white/80 backdrop-blur-md border-b border-gray-100 px-6 py-4 flex justify-between items-center">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 bg-black rounded-lg flex items-center justify-center text-white font-bold text-xl">A</div>
          <h1 className="text-xl font-black tracking-tighter uppercase">Artie Printz</h1>
        </div>
        
        <nav className="hidden md:flex gap-2">
          <NavItem id="billing" icon={ReceiptText} label="Billing" />
          <NavItem id="dashboard" icon={LayoutDashboard} label="Dashboard" />
          <NavItem id="admin" icon={Settings} label="Inventory" />
        </nav>

        <div className="flex items-center gap-4">
          <div className="hidden sm:flex items-center gap-2">
            <div className="text-right">
              <div className="text-xs font-black uppercase tracking-tighter leading-none">{user.displayName}</div>
              <div className="text-[10px] text-gray-400 font-bold uppercase tracking-widest">Admin</div>
            </div>
            {user.photoURL && <img src={user.photoURL} alt="" className="w-8 h-8 rounded-full border border-gray-100" referrerPolicy="no-referrer" />}
          </div>
          <button 
            onClick={logout}
            className="p-2 text-gray-400 hover:text-red-500 transition-colors"
            title="Logout"
          >
            <LogOut size={20} />
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-6">
        <AnimatePresence mode="wait">
          {view === 'billing' && (
            <motion.div 
              key="billing"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="grid grid-cols-1 lg:grid-cols-3 gap-8"
            >
              {/* Product Selection */}
              <div className="lg:col-span-2 space-y-6">
                <div className="flex justify-between items-end">
                  <h2 className="text-2xl font-bold">Select Products</h2>
                  <div className="text-sm text-gray-400 font-mono uppercase tracking-widest">Inventory: {products.length}</div>
                </div>
                
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                  {products.map(product => (
                    <motion.button
                      key={product.id}
                      whileHover={{ scale: 1.02 }}
                      whileTap={{ scale: 0.98 }}
                      onClick={() => addToCart(product.id)}
                      className="group relative bg-white border border-gray-100 p-4 rounded-2xl text-left hover:border-brand-blue hover:shadow-xl transition-all duration-300"
                    >
                      <div className="mb-2">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-brand-blue bg-blue-50 px-2 py-0.5 rounded-full">
                          {product.category}
                        </span>
                      </div>
                      <h3 className="font-bold text-lg leading-tight mb-1 group-hover:text-brand-blue transition-colors">{product.name}</h3>
                      <p className="text-gray-500 font-mono text-sm">₹{product.price}</p>
                      <div className="absolute bottom-4 right-4 opacity-0 group-hover:opacity-100 transition-opacity">
                        <Plus size={20} className="text-brand-blue" />
                      </div>
                    </motion.button>
                  ))}
                </div>
              </div>

              {/* Cart Section */}
              <div className="lg:col-span-1">
                <div className="sticky top-24 space-y-6">
                  <div className="bg-gray-50 rounded-3xl p-6 border border-gray-100 shadow-sm">
                    <div className="flex items-center justify-between mb-6">
                      <h2 className="text-xl font-bold flex items-center gap-2">
                        <ShoppingCart size={20} />
                        Cart
                      </h2>
                      {cart.length > 0 && (
                        <button onClick={clearCart} className="text-xs text-red-500 font-bold uppercase tracking-widest hover:underline">
                          Clear
                        </button>
                      )}
                    </div>

                    <div className="space-y-4 mb-8 max-h-[40vh] overflow-y-auto pr-2">
                      {cart.length === 0 ? (
                        <div className="text-center py-12 text-gray-400">
                          <Package size={48} className="mx-auto mb-4 opacity-20" />
                          <p className="text-sm">Your cart is empty</p>
                        </div>
                      ) : (
                        cart.map(item => {
                          const product = products.find(p => p.id === item.productId);
                          if (!product) return null;
                          return (
                            <div key={item.productId} className="flex items-center justify-between gap-4">
                              <div className="flex-1">
                                <h4 className="font-bold text-sm leading-tight">{product.name}</h4>
                                <p className="text-xs text-gray-500">₹{product.price} each</p>
                              </div>
                              <div className="flex items-center gap-3 bg-white rounded-full border border-gray-200 px-2 py-1">
                                <button onClick={() => updateQuantity(item.productId, -1)} className="p-1 hover:text-brand-blue">
                                  <Minus size={14} />
                                </button>
                                <span className="text-sm font-bold w-4 text-center">{item.quantity}</span>
                                <button onClick={() => updateQuantity(item.productId, 1)} className="p-1 hover:text-brand-blue">
                                  <Plus size={14} />
                                </button>
                              </div>
                              <button onClick={() => removeFromCart(item.productId)} className="text-gray-300 hover:text-red-500 transition-colors">
                                <Trash2 size={16} />
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>

                    {/* Customer Info */}
                    <div className="space-y-3 mb-6">
                      <div className="relative">
                        <User className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                        <input
                          type="text"
                          placeholder="Customer Name"
                          value={customerName}
                          onChange={e => setCustomerName(e.target.value)}
                          className="w-full bg-white border border-gray-200 rounded-xl py-2.5 pl-10 pr-4 text-sm focus:outline-none focus:border-brand-blue transition-colors"
                        />
                      </div>
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm font-bold">+91</span>
                        <input
                          type="tel"
                          placeholder="Phone Number"
                          value={phoneNumber}
                          onChange={e => setPhoneNumber(e.target.value)}
                          className="w-full bg-white border border-gray-200 rounded-xl py-2.5 pl-12 pr-4 text-sm focus:outline-none focus:border-brand-blue transition-colors"
                        />
                      </div>
                      <div className="relative">
                        <textarea
                          placeholder="Order Notes (e.g. Size XL, Color Red)"
                          value={orderNotes}
                          onChange={e => setOrderNotes(e.target.value)}
                          rows={2}
                          className="w-full bg-white border border-gray-200 rounded-xl py-2.5 px-4 text-sm focus:outline-none focus:border-brand-blue transition-colors resize-none"
                        />
                      </div>
                    </div>

                    <div className="border-t border-gray-200 pt-6 space-y-4">
                      <div className="flex justify-between items-end">
                        <span className="text-gray-500 text-sm uppercase tracking-widest font-bold">Total Amount</span>
                        <span className="text-3xl font-black">₹{cartTotal}</span>
                      </div>
                      
                      <div className="grid grid-cols-2 gap-3">
                        <button
                          onClick={() => handlePlaceOrder(false)}
                          className="bg-black text-white font-black py-4 rounded-2xl flex items-center justify-center gap-2 hover:shadow-xl hover:-translate-y-0.5 active:translate-y-0 transition-all duration-300 uppercase tracking-widest text-[10px]"
                        >
                          <CheckCircle2 size={16} />
                          Place Order
                        </button>
                        <button
                          onClick={() => handlePlaceOrder(true)}
                          className="bg-brand-yellow text-black font-black py-4 rounded-2xl flex items-center justify-center gap-2 hover:shadow-xl hover:-translate-y-0.5 active:translate-y-0 transition-all duration-300 uppercase tracking-widest text-[10px]"
                        >
                          <Send size={16} />
                          Send Bill
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {view === 'dashboard' && (
            <motion.div 
              key="dashboard"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-8"
            >
              <h2 className="text-3xl font-black uppercase tracking-tighter">Sales Dashboard</h2>
              
              {/* Stats Grid */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="bg-white border border-gray-100 p-8 rounded-3xl shadow-sm">
                  <div className="flex items-center gap-3 text-brand-blue mb-4">
                    <TrendingUp size={24} />
                    <span className="text-xs font-bold uppercase tracking-widest">Today's Sales</span>
                  </div>
                  <div className="text-4xl font-black">₹{todaySales}</div>
                  <p className="text-gray-400 text-xs mt-2">Updated just now</p>
                </div>
                
                <div className="bg-white border border-gray-100 p-8 rounded-3xl shadow-sm">
                  <div className="flex items-center gap-3 text-brand-blue mb-4">
                    <History size={24} />
                    <span className="text-xs font-bold uppercase tracking-widest">Today's Orders</span>
                  </div>
                  <div className="text-4xl font-black">{todayOrdersCount}</div>
                  <p className="text-gray-400 text-xs mt-2">Total successful bills</p>
                </div>

                <div className="bg-black text-white p-8 rounded-3xl shadow-xl">
                  <div className="flex items-center gap-3 text-brand-yellow mb-4">
                    <CheckCircle2 size={24} />
                    <span className="text-xs font-bold uppercase tracking-widest">All Time Sales</span>
                  </div>
                  <div className="text-4xl font-black">₹{orders.reduce((s, o) => s + o.total, 0)}</div>
                  <p className="text-gray-400 text-xs mt-2">Lifetime revenue</p>
                </div>
              </div>

              {/* Recent Orders */}
              <div className="bg-white border border-gray-100 rounded-3xl overflow-hidden shadow-sm">
                <div className="p-6 border-b border-gray-100 flex justify-between items-center">
                  <h3 className="font-bold text-lg">Recent Orders</h3>
                  <button className="text-xs font-bold text-brand-blue uppercase tracking-widest">View All</button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="bg-gray-50 text-[10px] uppercase tracking-widest font-bold text-gray-400">
                        <th className="px-6 py-4">Date</th>
                        <th className="px-6 py-4">Customer</th>
                        <th className="px-6 py-4">Items & Notes</th>
                        <th className="px-6 py-4">Status</th>
                        <th className="px-6 py-4 text-right">Total</th>
                        <th className="px-6 py-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {orders.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-6 py-12 text-center text-gray-400">No orders yet</td>
                        </tr>
                      ) : (
                        orders.slice(0, 10).map(order => (
                          <tr key={order.id} className="hover:bg-gray-50 transition-colors">
                            <td className="px-6 py-4 text-sm text-gray-500">
                              {new Date(order.date).toLocaleDateString()}
                            </td>
                            <td className="px-6 py-4">
                              <div className="font-bold text-sm">{order.customerName}</div>
                              <div className="text-xs text-gray-400 font-mono">{order.phoneNumber}</div>
                            </td>
                            <td className="px-6 py-4">
                              <div className="text-xs text-gray-600 font-medium">
                                {order.items.map(i => `${i.name} (x${i.quantity})`).join(', ')}
                              </div>
                              {order.notes && (
                                <div className="mt-1 text-[10px] text-brand-blue bg-blue-50 px-2 py-0.5 rounded inline-block font-bold uppercase tracking-wider">
                                  Note: {order.notes}
                                </div>
                              )}
                            </td>
                            <td className="px-6 py-4">
                              <select
                                value={order.status}
                                onChange={(e) => updateOrderStatus(order.id, e.target.value as OrderStatus)}
                                className={`text-[10px] font-bold uppercase tracking-widest px-3 py-1.5 rounded-full border-none focus:ring-2 focus:ring-brand-blue cursor-pointer transition-all ${
                                  order.status === 'Delivered' ? 'bg-green-100 text-green-700' :
                                  order.status === 'Shipped' ? 'bg-blue-100 text-blue-700' :
                                  order.status === 'Cancelled' ? 'bg-red-100 text-red-700' :
                                  'bg-yellow-100 text-yellow-700'
                                }`}
                              >
                                <option value="Pending">Pending</option>
                                <option value="Shipped">Shipped</option>
                                <option value="Delivered">Delivered</option>
                                <option value="Cancelled">Cancelled</option>
                              </select>
                            </td>
                            <td className="px-6 py-4 text-right font-black text-sm">₹{order.total}</td>
                            <td className="px-6 py-4 text-right">
                              <button 
                                onClick={() => deleteOrder(order.id)}
                                className="text-gray-300 hover:text-red-500 transition-colors p-2"
                              >
                                <Trash2 size={16} />
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </motion.div>
          )}

          {view === 'admin' && (
            <motion.div 
              key="admin"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-8"
            >
              <div className="flex justify-between items-center">
                <h2 className="text-3xl font-black uppercase tracking-tighter">Inventory Management</h2>
                <button 
                  onClick={() => setIsAddingProduct(true)}
                  className="bg-black text-white px-6 py-3 rounded-2xl font-bold text-sm flex items-center gap-2 hover:shadow-xl transition-all"
                >
                  <Plus size={18} />
                  Add New Product
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {products.map(product => (
                  <div key={product.id} className="bg-white border border-gray-100 p-6 rounded-3xl shadow-sm flex justify-between items-start group">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-widest text-brand-blue mb-2 block">
                        {product.category}
                      </span>
                      <h3 className="font-bold text-xl mb-1">{product.name}</h3>
                      <p className="text-gray-500 font-mono">₹{product.price}</p>
                    </div>
                    <button 
                      onClick={() => deleteProduct(product.id)}
                      className="text-gray-300 hover:text-red-500 p-2 transition-colors"
                    >
                      <Trash2 size={20} />
                    </button>
                  </div>
                ))}
              </div>

              {/* Add Product Modal */}
              <AnimatePresence>
                {isAddingProduct && (
                  <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
                    <motion.div 
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      onClick={() => setIsAddingProduct(false)}
                      className="absolute inset-0 bg-black/40 backdrop-blur-sm"
                    />
                    <motion.div 
                      initial={{ scale: 0.9, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.9, opacity: 0 }}
                      className="relative bg-white w-full max-w-md rounded-3xl p-8 shadow-2xl"
                    >
                      <div className="flex justify-between items-center mb-6">
                        <h3 className="text-xl font-black uppercase tracking-tight">New Product</h3>
                        <button onClick={() => setIsAddingProduct(false)} className="text-gray-400 hover:text-black">
                          <X size={24} />
                        </button>
                      </div>
                      
                      <div className="space-y-4">
                        <div>
                          <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-1 block">Product Name</label>
                          <input 
                            type="text" 
                            value={newProduct.name || ''}
                            onChange={e => setNewProduct({...newProduct, name: e.target.value})}
                            className="w-full bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 focus:outline-none focus:border-brand-blue"
                            placeholder="e.g. Oversized Tee"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-1 block">Price (₹)</label>
                            <input 
                              type="number" 
                              value={newProduct.price || ''}
                              onChange={e => setNewProduct({...newProduct, price: Number(e.target.value)})}
                              className="w-full bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 focus:outline-none focus:border-brand-blue"
                              placeholder="599"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-1 block">Category</label>
                            <select 
                              value={newProduct.category}
                              onChange={e => setNewProduct({...newProduct, category: e.target.value as any})}
                              className="w-full bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 focus:outline-none focus:border-brand-blue appearance-none"
                            >
                              <option value="T-shirt">T-shirt</option>
                              <option value="Poster">Poster</option>
                              <option value="Magazine">Magazine</option>
                            </select>
                          </div>
                        </div>
                        
                        <button 
                          onClick={addProduct}
                          className="w-full bg-brand-blue text-white font-bold py-4 rounded-2xl mt-4 hover:shadow-lg transition-all"
                        >
                          Add to Inventory
                        </button>
                      </div>
                    </motion.div>
                  </div>
                )}
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Confirmation Modal */}
      <AnimatePresence>
        {confirmModal.show && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setConfirmModal(prev => ({ ...prev, show: false }))}
              className="absolute inset-0 bg-black/40 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="relative bg-white w-full max-w-sm rounded-[2rem] p-8 shadow-2xl text-center"
            >
              <div className="w-16 h-16 bg-red-50 text-red-500 rounded-2xl flex items-center justify-center mx-auto mb-6">
                <Trash2 size={32} />
              </div>
              <h3 className="text-xl font-black uppercase tracking-tight mb-2">{confirmModal.title}</h3>
              <p className="text-gray-500 text-sm mb-8">{confirmModal.message}</p>
              
              <div className="grid grid-cols-2 gap-3">
                <button 
                  onClick={() => setConfirmModal(prev => ({ ...prev, show: false }))}
                  className="bg-gray-100 text-gray-500 font-bold py-3 rounded-xl hover:bg-gray-200 transition-colors uppercase tracking-widest text-[10px]"
                >
                  Cancel
                </button>
                <button 
                  onClick={confirmModal.onConfirm}
                  className="bg-red-500 text-white font-bold py-3 rounded-xl hover:bg-red-600 transition-colors uppercase tracking-widest text-[10px]"
                >
                  Delete
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Mobile Bottom Nav */}
      <div className="md:hidden fixed bottom-6 left-6 right-6 z-40">
        <div className="bg-white/90 backdrop-blur-xl border border-gray-100 shadow-2xl rounded-full p-2 flex justify-around items-center">
          <button 
            onClick={() => setView('billing')}
            className={`p-3 rounded-full transition-all ${view === 'billing' ? 'bg-black text-white' : 'text-gray-400'}`}
          >
            <ReceiptText size={20} />
          </button>
          <button 
            onClick={() => setView('dashboard')}
            className={`p-3 rounded-full transition-all ${view === 'dashboard' ? 'bg-black text-white' : 'text-gray-400'}`}
          >
            <LayoutDashboard size={20} />
          </button>
          <button 
            onClick={() => setView('admin')}
            className={`p-3 rounded-full transition-all ${view === 'admin' ? 'bg-black text-white' : 'text-gray-400'}`}
          >
            <Settings size={20} />
          </button>
        </div>
      </div>

      {/* Footer */}
      <footer className="mt-20 py-12 border-t border-gray-50 px-6 text-center">
        <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-gray-300">
          © 2026 ARTIE PRINTZ • PRIVATE BILLING SYSTEM
        </p>
      </footer>
    </div>
  );
}
