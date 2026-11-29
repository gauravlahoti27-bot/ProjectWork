@echo off
title Build TrekMate
set "JAVA_HOME=C:\Aryan\tools\jdk-17.0.20.1+1"
set "PATH=C:\Aryan\tools\jdk-17.0.20.1+1\bin;C:\Aryan\tools\apache-maven-3.9.6\bin;%PATH%"

echo Compiling and packaging TrekMate JAR...
mvn clean package -DskipTests
echo Build complete.
pause

