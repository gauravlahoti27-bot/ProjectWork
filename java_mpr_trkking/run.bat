@echo off
title TrekMate Web Application
set "JAVA_HOME=C:\Aryan\tools\jdk-17.0.20.1+1"
set "PATH=C:\Aryan\tools\jdk-17.0.20.1+1\bin;C:\Aryan\tools\apache-maven-3.9.6\bin;%PATH%"

echo ==============================================================
echo              TrekMate - 2nd Year Mini Project
echo ==============================================================
echo Launching Spring Boot server on http://localhost:8080 ...
echo Demo Trekker: trekker@example.com / pass123
echo Demo Host:    host@example.com / admin123
echo ==============================================================

mvn spring-boot:run
pause

