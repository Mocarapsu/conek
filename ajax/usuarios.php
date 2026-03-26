<?php
require_once '../modelos/UsuarioModel.php';
// Aseguramos que la sesión esté iniciada para leer $_SESSION
if (session_status() === PHP_SESSION_NONE) session_start();

header("Content-Type: application/json");

$usuarioModel = new UsuarioModel();
$data = json_decode(file_get_contents("php://input"), true);
$method = $_SERVER['REQUEST_METHOD'];

switch ($method) {
    case 'POST':
        // --- CASO 1: LOGIN ---
        if (isset($data['accion']) && $data['accion'] == 'login') {
            $user = $usuarioModel->login($data['correo'], $data['contrasena']);
            if ($user) {
                $_SESSION['id_usuario'] = $user['id_usuario'];
                $_SESSION['nombre'] = $user['nombre'];
                unset($user['contrasena']); // No enviar pass
                echo json_encode(['success' => true, 'usuario' => $user]);
            } else {
                echo json_encode(['success' => false, 'error' => 'Correo o contraseña incorrectos']);
            }
        } 
        // --- CASO 2: LOGOUT (Cerrar Sesión) ---
        else if (isset($data['accion']) && $data['accion'] == 'logout') {
            session_destroy();
            echo json_encode(['success' => true]);
        }
        // --- CASO 3: REGISTRO ---
        else {
            if($usuarioModel->create($data)) {
                echo json_encode(['success' => true]);
            } else {
                echo json_encode(['success' => false, 'error' => 'Error al registrar']);
            }
        }
        break;

    case 'GET':
        // --- CASO 4: VERIFICAR SESIÓN ACTIVA ---
        if (isset($_GET['check_session'])) {
            if (isset($_SESSION['id_usuario'])) {
                echo json_encode([
                    'is_logged' => true, 
                    'id' => $_SESSION['id_usuario'], 
                    'nombre' => $_SESSION['nombre']
                ]);
            } else {
                echo json_encode(['is_logged' => false]);
            }
        } 
        // --- CASO 5: OBTENER UN USUARIO POR ID ---
        else if (isset($_GET['id'])) {
            echo json_encode($usuarioModel->getById($_GET['id']));
        }
        // --- CASO NUEVO: OBTENER TODOS LOS USUARIOS ---
        else {
            echo json_encode($usuarioModel->getAll());
        }
        break;
}
?>