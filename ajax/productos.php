<?php
require_once '../modelos/ProductoModel.php';
header("Content-Type: application/json");

$model = new ProductoModel();

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    if (isset($_GET['id'])) {
        echo json_encode($model->getById($_GET['id']));
    } else {
        echo json_encode($model->getAll());
    }
}
?>