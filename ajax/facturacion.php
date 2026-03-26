<?php
require_once '../modelos/FacturaModel.php';
header("Content-Type: application/json");

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $data = json_decode(file_get_contents("php://input"), true);
    $model = new FacturaModel();
    
    // Asumimos que $data trae todos los campos necesarios desde Facturama
    if($model->guardar($data)) {
        echo json_encode(['success' => true]);
    } else {
        echo json_encode(['success' => false, 'error' => 'Error guardando factura']);
    }
}
?>