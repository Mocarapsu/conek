<?php

session_start();

define("DB_HOST", "localhost");
define("DB_USER", "root");
define("DB_PASSWORD", "");
define("DB_NOMBRE", "pagina");
define("DB_CHARSET", "utf8mb4");

$conexion = new mysqli(DB_HOST, DB_USER, DB_PASSWORD, DB_NOMBRE);

if ($conexion->connect_error) {
    die("Error de conexión: " . $conexion->connect_error);
}

$conexion->set_charset(DB_CHARSET);
?>