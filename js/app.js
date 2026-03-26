// app.js - Versión corregida y completa

let usuarioActual = null;
const API_URL = 'ajax/'; // Ajusta si es necesario

document.addEventListener('DOMContentLoaded', () => {
    verificarSesion();
    cargarProductos();
});

// ==========================================
// 1. GESTIÓN DE SESIÓN
// ==========================================
async function verificarSesion() {
    try {
        const res = await fetch(API_URL + 'usuarios.php?check_session=1');
        const data = await res.json();
        if (data.is_logged) {
            usuarioActual = { id: data.id, nombre: data.nombre };
            actualizarInterfazUsuario(true);
            cargarCarrito();
        } else {
            usuarioActual = null;
            actualizarInterfazUsuario(false);
        }
    } catch (error) {
        console.error("Error verificando sesión", error);
    }
}

function actualizarInterfazUsuario(logueado) {
    const navInvitado = document.getElementById('nav-invitado');
    const navUsuario = document.getElementById('nav-usuario');
    const navVentas = document.getElementById('nav-ventas');
    const spanNombre = document.getElementById('span-nombre-usuario');

    if (logueado) {
        navInvitado.classList.add('d-none');
        navUsuario.classList.remove('d-none');
        navVentas.style.display = 'block';
        spanNombre.innerText = usuarioActual.nombre;
    } else {
        navInvitado.classList.remove('d-none');
        navUsuario.classList.add('d-none');
        navVentas.style.display = 'none';
        document.getElementById('contador-carrito').innerText = '0';
        document.getElementById('items-carrito').innerHTML = '<p class="text-center text-muted mt-5">Tu carrito está vacío</p>';
        document.getElementById('total-carrito').innerText = '$0.00';
    }
}

async function hacerLogin() {
    const email = document.getElementById('log-email').value;
    const pass = document.getElementById('log-pass').value;

    const res = await fetch(API_URL + 'usuarios.php', {
        method: 'POST',
        body: JSON.stringify({ accion: 'login', correo: email, contrasena: pass })
    });
    const data = await res.json();

    if (data.success) {
        usuarioActual = { id: data.usuario.id_usuario, nombre: data.usuario.nombre };
        actualizarInterfazUsuario(true);
        cargarCarrito();

        const modal = bootstrap.Modal.getInstance(document.getElementById('modalAuth'));
        modal.hide();

        alert("¡Bienvenido de nuevo!");
    } else {
        alert(data.error);
    }
}

async function hacerRegistro() {
    const datos = {
        nombre: document.getElementById('reg-nombre').value,
        correo: document.getElementById('reg-email').value,
        contrasena: document.getElementById('reg-pass').value,
        telefono: document.getElementById('reg-tel').value,
        direccion: document.getElementById('reg-dir').value
    };

    const res = await fetch(API_URL + 'usuarios.php', {
        method: 'POST',
        body: JSON.stringify(datos)
    });
    const data = await res.json();

    if (data.success) {
        alert("Registro exitoso. Ahora por favor inicia sesión.");
        const triggerEl = document.querySelector('#authTabs button[data-bs-target="#tab-login"]');
        bootstrap.Tab.getInstance(triggerEl).show();
    } else {
        alert("Error: " + data.error);
    }
}

async function logout() {
    if (!confirm("¿Cerrar sesión?")) return;

    await fetch(API_URL + 'usuarios.php', {
        method: 'POST',
        body: JSON.stringify({ accion: 'logout' })
    });

    usuarioActual = null;
    actualizarInterfazUsuario(false);

    document.getElementById('log-email').value = '';
    document.getElementById('log-pass').value = '';

    alert("Sesión cerrada");
}

// ==========================================
// 2. PRODUCTOS
// ==========================================
async function cargarProductos() {
    const res = await fetch(API_URL + 'productos.php');
    const productos = await res.json();
    const contenedor = document.getElementById('lista-productos');
    contenedor.innerHTML = '';

    productos.forEach(prod => {
        const img = prod.url_imagen || 'https://via.placeholder.com/300';
        contenedor.innerHTML += `
        <div class="col">
            <div class="card h-100">
                <img src="${img}" class="card-img-top p-3" alt="${prod.nombre}">
                <div class="card-body d-flex flex-column">
                    <h6 class="card-title fw-bold">${prod.nombre}</h6>
                    <p class="text-muted small mb-auto">${prod.descripcion || ''}</p>
                    <div class="d-flex justify-content-between align-items-center mt-3">
                        <span class="h5 mb-0">$${parseFloat(prod.precio).toFixed(2)}</span>
                        <button class="btn btn-dark btn-sm" onclick="intentoAgregar(${prod.id_producto})">Agregar</button>
                    </div>
                </div>
            </div>
        </div>`;
    });
}

// ==========================================
// 3. CARRITO
// ==========================================
function intentoAgregar(idProducto) {
    if (usuarioActual === null) {
        alert("Para agregar al carrito, primero debes iniciar sesión");
        const modal = new bootstrap.Modal(document.getElementById('modalAuth'));
        modal.show();
    } else {
        agregarCarrito(idProducto);
    }
}

function abrirCarrito() {
    if (usuarioActual === null) {
        alert("Inicia sesión para ver tu carrito.");
        const modal = new bootstrap.Modal(document.getElementById('modalAuth'));
        modal.show();
    } else {
        const offcanvas = new bootstrap.Offcanvas(document.getElementById('offcanvasCarrito'));
        offcanvas.show();
    }
}

async function agregarCarrito(idProducto) {
    const res = await fetch(API_URL + 'carrito.php', {
        method: 'POST',
        body: JSON.stringify({ id_usuario: usuarioActual.id, id_producto: idProducto, cantidad: 1 })
    });
    const data = await res.json();
    if (data.success) {
        cargarCarrito();
        const offcanvas = new bootstrap.Offcanvas(document.getElementById('offcanvasCarrito'));
        offcanvas.show();
    } else {
        alert('Error: ' + data.error);
    }
}

async function cargarCarrito() {
    if (!usuarioActual) return;
    const res = await fetch(`${API_URL}carrito.php?id_usuario=${usuarioActual.id}`);
    const items = await res.json();
    pintarCarritoHTML(items);
}

function pintarCarritoHTML(items) {
    const lista = document.getElementById('items-carrito');
    const totalLabel = document.getElementById('total-carrito');
    const contadorLabel = document.getElementById('contador-carrito');
    lista.innerHTML = '';
    let total = 0;
    let count = 0;

    if (!items || items.length === 0 || items.error) {
        lista.innerHTML = '<p class="text-center text-muted mt-5">Carrito vacío</p>';
        totalLabel.innerText = "$0.00";
        contadorLabel.innerText = "0";
        return;
    }

    items.forEach(item => {
        const subtotal = item.precio * item.cantidad;
        total += subtotal;
        count += parseInt(item.cantidad);
        lista.innerHTML += `
        <div class="card mb-2 p-2">
            <div class="d-flex justify-content-between">
                <strong>${item.nombre}</strong>
                <span>$${subtotal.toFixed(2)}</span>
            </div>
            <div class="d-flex justify-content-between align-items-center mt-2">
                <div>
                    <button class="btn btn-sm btn-outline-secondary" onclick="cambiarCantidad(${item.id_carrito}, ${item.cantidad - 1})">-</button>
                    <span class="mx-2">${item.cantidad}</span>
                    <button class="btn btn-sm btn-outline-secondary" onclick="cambiarCantidad(${item.id_carrito}, ${item.cantidad + 1})">+</button>
                </div>
                <button class="btn btn-sm text-danger" onclick="eliminarItem(${item.id_carrito})"><i class="bi bi-trash"></i></button>
            </div>
        </div>`;
    });
    totalLabel.innerText = `$${total.toFixed(2)}`;
    contadorLabel.innerText = count;
}

async function cambiarCantidad(id, cant) {
    if (cant < 1) {
        eliminarItem(id);
        return;
    }
    await fetch(API_URL + 'carrito.php', {
        method: 'PUT',
        body: JSON.stringify({ id_carrito: id, cantidad: cant })
    });
    cargarCarrito();
}

async function eliminarItem(id) {
    if (!confirm("¿Borrar?")) return;
    await fetch(API_URL + `carrito.php?id_carrito=${id}`, { method: 'DELETE' });
    cargarCarrito();
}

// ==========================================
// 4. COMPRA (CON CONEXIÓN REAL AL PHP)
// ==========================================
async function realizarCompra() {
    if (!usuarioActual) {
        alert("Debes iniciar sesión");
        return;
    }

    // Abrir modal de pago
    const modalPago = new bootstrap.Modal(document.getElementById('modalPago'));
    modalPago.show();

    // Promesa para manejar la selección del usuario
    return new Promise((resolve) => {
        const opciones = document.querySelectorAll('.pago-opcion');
        
        const handler = async (e) => {
            const metodo = e.currentTarget.dataset.metodo;
            
            // Cerrar modal y remover listeners para evitar clics dobles
            modalPago.hide();
            opciones.forEach(btn => btn.removeEventListener('click', handler));

            alert(`Generando orden de pago seguro... 🔒`);

            try {
                // LLAMADA AL JEFE: Nuestro archivo venta.php
                const res = await fetch(API_URL + 'venta.php', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        accion: 'crear',
                        id_usuario: usuarioActual.id,
                        metodo_pago: metodo
                    })
                });
                
                const data = await res.json();

                // Si PHP se conectó a Conekta y nos devuelve la URL de cobro
                if (data.checkout_url) {
                    window.location.href = data.checkout_url; // ¡Redirige a la pasarela!
                } else if (data.success) {
                    alert(`✅ Venta #${data.id_venta} creada.`);
                    cargarCarrito();
                    abrirVentas();
                } else {
                    alert("Error: " + data.error);
                }
            } catch (error) {
                console.error("Error al procesar la compra:", error);
                alert("Hubo un problema de conexión al procesar tu pago.");
            }
            
            resolve();
        };

        // Agregar el evento a todos los botones del modal de pago
        opciones.forEach(btn => btn.addEventListener('click', handler));

        // Si el usuario cierra el modal dándole a la "X" o afuera, limpiamos eventos
        document.getElementById('modalPago').addEventListener('hidden.bs.modal', () => {
            opciones.forEach(btn => btn.removeEventListener('click', handler));
            resolve();
        }, { once: true });
    });
}

// ==========================================
// 5. VENTAS (Mis Ventas)
// ==========================================
function abrirVentas() {
    if (!usuarioActual) {
        alert("Debes iniciar sesión");
        return;
    }
    const modalElement = document.getElementById('modalVentas');
    if (!modalElement) {
        alert("Error: No se encontró el modal de ventas. Revisa el HTML.");
        return;
    }
    cargarVentas();
    const modal = new bootstrap.Modal(modalElement);
    modal.show();
}

async function cargarVentas() {
    const lista = document.getElementById('lista-ventas');
    if (!lista) return;
    lista.innerHTML = '<p class="text-center">Cargando...</p>';

    try {
        const res = await fetch(API_URL + `venta.php?id_usuario=${usuarioActual.id}`);
        const data = await res.json();

        if (data.success) {
            const ventas = data.ventas;
            if (ventas.length === 0) {
                lista.innerHTML = '<p class="text-center text-muted">No tienes ventas.</p>';
            } else {
                let html = '';
                ventas.forEach(v => {
                    html += `
                        <div class="list-group-item d-flex justify-content-between align-items-center">
                            <div>
                                <strong>Venta #${v.id_venta}</strong><br>
                                <small>Fecha: ${new Date(v.fecha).toLocaleString()}</small><br>
                                <span class="badge ${v.estatus === 'pendiente' ? 'bg-warning' : 'bg-secondary'}">${v.estatus}</span>
                            </div>
                            ${v.estatus === 'pendiente' ?
                                `<button class="btn btn-danger btn-sm" onclick="cancelarVenta(${v.id_venta})">Cancelar venta</button>` :
                                '<span class="text-muted">Cancelada</span>'}
                        </div>
                    `;
                });
                lista.innerHTML = html;
            }
        } else {
            lista.innerHTML = '<p class="text-danger">Error al cargar ventas</p>';
        }
    } catch (error) {
        console.error(error);
        lista.innerHTML = '<p class="text-danger">Error de conexión</p>';
    }
}

async function cancelarVenta(idVenta) {
    if (!confirm('¿Estás seguro de cancelar esta venta? Se devolverá el stock.')) return;

    try {
        const res = await fetch(API_URL + 'venta.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                accion: 'cancelar',
                id_venta: idVenta
            })
        });
        const data = await res.json();
        if (data.success) {
            alert('Venta cancelada. Stock restaurado.');
            cargarVentas(); // Recargar la lista
        } else {
            alert('Error: ' + data.error);
        }
    } catch (error) {
        alert('Error de conexión');
    }
}

// ==========================================
// 6. MEJORAS VISUALES (Three.js y animaciones)
// ==========================================

// Preloader
window.addEventListener('load', () => {
  const preloader = document.getElementById('preloader');
  if (preloader) {
    preloader.classList.add('hidden');
    setTimeout(() => preloader.remove(), 1000);
  }
});

// Scroll reveal (fade-up)
function revealOnScroll() {
  const elements = document.querySelectorAll('.fade-up');
  elements.forEach(el => {
    const rect = el.getBoundingClientRect();
    const windowHeight = window.innerHeight;
    if (rect.top < windowHeight - 100) {
      el.classList.add('visible');
    }
  });
}
document.addEventListener('DOMContentLoaded', () => {
  // Añadir clase fade-up a productos y otros elementos
  document.querySelectorAll('.col').forEach(el => el.classList.add('fade-up'));
  revealOnScroll();
});
window.addEventListener('scroll', revealOnScroll);

// Navbar shrink on scroll
window.addEventListener('scroll', () => {
  const navbar = document.querySelector('.navbar');
  if (window.scrollY > 50) {
    navbar.classList.add('scrolled');
  } else {
    navbar.classList.remove('scrolled');
  }
});

// Three.js: fondo de partículas elegante
function initThree() {
  const canvasContainer = document.createElement('div');
  canvasContainer.id = 'three-canvas';
  document.body.prepend(canvasContainer);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf8f4f0); // pearl

  const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
  camera.position.z = 30;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setClearColor(0x000000, 0); // transparent background
  canvasContainer.appendChild(renderer.domElement);

  // Partículas
  const particlesGeometry = new THREE.BufferGeometry();
  const particlesCount = 1000;
  const posArray = new Float32Array(particlesCount * 3);

  for (let i = 0; i < particlesCount * 3; i += 3) {
    posArray[i] = (Math.random() - 0.5) * 60;
    posArray[i + 1] = (Math.random() - 0.5) * 60;
    posArray[i + 2] = (Math.random() - 0.5) * 60;
  }

  particlesGeometry.setAttribute('position', new THREE.BufferAttribute(posArray, 3));

  // Material con color rosa oro
  const particlesMaterial = new THREE.PointsMaterial({
    size: 0.15,
    color: 0xe0b0a0,
    transparent: true,
    opacity: 0.6,
    blending: THREE.AdditiveBlending,
  });

  const particlesMesh = new THREE.Points(particlesGeometry, particlesMaterial);
  scene.add(particlesMesh);

  // Mouse interaction
  let mouseX = 0;
  let mouseY = 0;
  document.addEventListener('mousemove', (e) => {
    mouseX = (e.clientX / window.innerWidth) * 2 - 1;
    mouseY = -(e.clientY / window.innerHeight) * 2 + 1;
  });

  // Animación
  function animate() {
    requestAnimationFrame(animate);

    // Rotación suave influenciada por el mouse
    particlesMesh.rotation.y += 0.0002 + mouseX * 0.0005;
    particlesMesh.rotation.x += 0.0001 + mouseY * 0.0003;

    renderer.render(scene, camera);
  }
  animate();

  // Resize
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
}

// Cargar Three.js dinámicamente y luego iniciar
function loadThreeJS() {
  const script = document.createElement('script');
  script.src = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
  script.onload = initThree;
  document.head.appendChild(script);
}

// Iniciar Three.js después de que cargue la página
document.addEventListener('DOMContentLoaded', loadThreeJS);