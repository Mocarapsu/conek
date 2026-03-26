<?php
require_once '../modelos/VentaModel.php';
require_once '../modelos/CarritoModel.php';

header("Content-Type: application/json");

$model = new VentaModel();
$carritoModel = new CarritoModel();
$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'POST') {
    $data = json_decode(file_get_contents("php://input"), true);
    if (!isset($data['accion'])) {
        echo json_encode(['success' => false, 'error' => 'No se especificó acción']);
        exit;
    }

    switch ($data['accion']) {
        case 'crear':
            if (isset($data['id_usuario'])) {
                $id_usuario = $data['id_usuario'];
                
                $items = $carritoModel->getByUsuario($id_usuario);
                if (empty($items)) {
                    echo json_encode(['success' => false, 'error' => 'El carrito está vacío']);
                    exit;
                }

                // 1. CREAMOS LA VENTA EN PHP PARA TENER EL ID
                $resultado_bd = $model->crearVenta($id_usuario);
                $id_venta = $resultado_bd['id_venta'] ?? 0;

                // 2. GENERAMOS LA REFERENCIA EXACTA PARA NODE.JS
                $reference = "venta_" . $id_venta . "_" . uniqid();

                $line_items = [];
                $cart_snapshot_arr = []; // Esto lo necesita Node.js después
                foreach ($items as $item) {
                    $line_items[] = [
                        "name" => $item['nombre'],
                        "unit_price" => intval($item['precio'] * 100),
                        "quantity" => intval($item['cantidad'])
                    ];
                    $cart_snapshot_arr[$item['id_producto']] = $item['cantidad'];
                }

                $conekta_secret_key = "key_mUDvuvbSU3XUF7vFjJUhMd9"; 
                $conekta_public_key = "key_FS4gWPXHKyPVp6OwJCBL3lO";
                
                // 3. AGREGAMOS EL METADATA AL PAYLOAD DE CONEKTA
                $payload = [
                    "name" => "Compra en Pestañas Store",
                    "type" => "PaymentLink",
                    "recurrent" => false,
                    "expires_at" => time() + (60 * 60 * 24),
                    "allowed_payment_methods" => ["card", "cash", "bank_transfer"],
                    "needs_shipping_contact" => false,
                    "order_template" => [
                        "line_items" => $line_items,
                        "currency" => "MXN",
                        "metadata" => [
                            "ref" => $reference // <--- ¡VITAL PARA QUE EL WEBHOOK FUNCIONE!
                        ],
                        "customer_info" => [
                            "name" => "Cliente Web",
                            "email" => "cliente@pestanastore.com",
                            "phone" => "+525555555555"
                        ]
                    ]
                ];

                $ch = curl_init("https://api.conekta.io/checkouts");
                curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
                curl_setopt($ch, CURLOPT_CUSTOMREQUEST, "POST");
                curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($payload));
                curl_setopt($ch, CURLOPT_HTTPHEADER, [
                    "Accept: application/vnd.conekta-v2.1.0+json",
                    "Content-Type: application/json",
                    "Authorization: Basic " . base64_encode($conekta_secret_key . ":")
                ]);

                $response = curl_exec($ch);
                $err = curl_error($ch);
                curl_close($ch);

                if ($err) {
                    echo json_encode(['success' => false, 'error' => 'Error conectando con Conekta.']);
                    exit;
                }

                $resObj = json_decode($response, true);

                if (isset($resObj['url'])) {
                    
                    // 4. ¡INSERTAMOS EN CONEKTA_PAYMENTS ANTES DE REDIRIGIR!
                    $cart_snapshot = json_encode($cart_snapshot_arr);
                    $metadata_db = json_encode(["context" => ["usuario_id" => $id_usuario]]);
                    
                    // Conexión rápida a la BD para salvar a Node.js
                    $conn = new mysqli("localhost", "root", "", "pagina");
                    if (!$conn->connect_error) {
                        // Insertamos con la referencia para que Node la encuentre
                        $stmt = $conn->prepare("INSERT INTO conekta_payments (id_usuario, venta_id, reference, status, cart_snapshot, metadata, amount_cents) VALUES (?, ?, ?, 'pending', ?, ?, 0)");
                        $stmt->bind_param("iisss", $id_usuario, $id_venta, $reference, $cart_snapshot, $metadata_db);
                        $stmt->execute();
                        $stmt->close();
                        $conn->close();
                    }

                    echo json_encode([
                        'success' => true, 
                        'id_venta' => $id_venta,
                        'checkout_url' => $resObj['url']
                    ]);
                } else {
                    echo json_encode(['success' => false, 'error' => 'Error en Conekta: ' . json_encode($resObj)]);
                }

            } else {
                echo json_encode(['success' => false, 'error' => 'Falta id_usuario']);
            }
            break;
            
        case 'cancelar':
            if (isset($data['id_venta'])) {
                echo json_encode($model->cancelarVenta($data['id_venta']));
            } else {
                echo json_encode(['success' => false, 'error' => 'Falta id_venta']);
            }
            break;
            
        default:
            echo json_encode(['success' => false, 'error' => 'Acción no válida']);
    }
} elseif ($method === 'GET') {
    if (isset($_GET['id_usuario'])) {
        $ventas = $model->getVentasByUsuario($_GET['id_usuario']);
        echo json_encode(['success' => true, 'ventas' => $ventas]);
    } else {
        echo json_encode(['success' => false, 'error' => 'Falta id_usuario']);
    }
} else {
    echo json_encode(['success' => false, 'error' => 'Método no permitido']);
}
?>