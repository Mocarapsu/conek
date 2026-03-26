<?php
require_once '../modelos/CarritoModel.php';
header("Content-Type: application/json");

$model = new CarritoModel();
$data = json_decode(file_get_contents("php://input"), true);

switch ($_SERVER['REQUEST_METHOD']) {
    case 'GET':
        if(isset($_GET['id_usuario'])) {
            echo json_encode($model->getByUsuario($_GET['id_usuario']));
        }
        break;

    case 'POST':
        if(isset($data['id_usuario']) && isset($data['id_producto'])) {
            $cant = $data['cantidad'] ?? 1;
            
            $respuesta = $model->agregar($data['id_usuario'], $data['id_producto'], $cant);
            
            if (is_array($respuesta) && isset($respuesta['error'])) {
                // Si hay error
                echo json_encode(['success' => false, 'error' => $respuesta['error']]);
            } else {
                // Si no es array, es true, sale bien
                echo json_encode(['success' => true]);
            }
        }
        break;

    case 'DELETE':
        if(isset($_GET['id_carrito'])) {
            echo json_encode(['success' => $model->eliminar($_GET['id_carrito'])]);
        }
        break;
        
    case 'PUT':
        if(isset($data['id_carrito']) && isset($data['cantidad'])) {
            if($data['cantidad'] < 1) {
                echo json_encode(['success' => false, 'error' => 'Cantidad inválida']);
            } else {
                $respuesta = $model->updateCantidad($data['id_carrito'], $data['cantidad']);
                
                if (is_array($respuesta) && isset($respuesta['error'])) {
                    echo json_encode(['success' => false, 'error' => $respuesta['error']]);
                } else {
                    echo json_encode(['success' => true]);
                }
            }
        }
        break;
}
?>